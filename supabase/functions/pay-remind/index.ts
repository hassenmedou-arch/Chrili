// اشريلي — تذكير بالدفعات التي تنتظر التحقق (يُستدعى كل 10 دقائق من pg_cron)
// + تذكير الزبون بسلته المتروكة (ساعتان بلا طلب، مرة واحدة كل 24 ساعة كحد أقصى)
// أول تذكير بعد 30 دقيقة، ثم كل 3 ساعات (3 تذكيرات كحد أقصى). المدير: إشعار + واتساب. الزبون: إشعار واحد «الدفع قيد التحقق».
import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendPush } from './webpush.ts';

const SITE = 'https://chrili.pages.dev/';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

async function deliver(userIds: string[], msg: (l: string) => Record<string, string>, kind: string, ref: string) {
  if (!userIds.length) return 0;
  const { data: v } = await admin.from('push_config').select('public_key,private_jwk').eq('id', 1).maybeSingle();
  if (!v) return 0;
  const { data: subs } = await admin.from('push_subs').select('id,endpoint,p256dh,auth,lang').in('user_id', userIds);
  let sent = 0, failed = 0;
  await Promise.all((subs || []).map(async (s) => {
    try {
      const st = await sendPush(s, JSON.stringify(msg(s.lang || 'ar')), v, SITE);
      if (st === 404 || st === 410) { await admin.from('push_subs').delete().eq('id', s.id); failed++; }
      else if (st >= 200 && st < 300) sent++; else failed++;
    } catch { failed++; }
  }));
  await admin.from('push_log').insert({ kind, ref, sent, failed });
  return sent;
}

// السلات المتروكة: claim_cart_reminders تختار السلات وتعلّمها «ذُكّرت» (لا تكرار)
async function remindCarts() {
  const { data, error } = await admin.rpc('claim_cart_reminders');
  if (error || !data?.length) return 0;
  let sent = 0;
  for (const c of data as { user_id: string; n: number; value: number }[]) {
    const amount = Number(c.value).toLocaleString('fr-FR') + ' MRU';
    sent += await deliver([c.user_id], (l) => ({
      title: l === 'fr' ? 'Votre panier vous attend' : 'سلتك تنتظرك',
      body: l === 'fr' ? `${c.n} article(s) · ${amount}. Finalisez votre commande, livraison sous 24 h.` : `${c.n} منتج · ${amount}. أكمل طلبك ويصلك خلال 24 ساعة.`,
      url: SITE + '?v=cart', tag: 'cart',
    }), 'cart_remind', c.user_id) ? 1 : 0;
  }
  return sent;
}

Deno.serve(async (req) => {
  const { data: k } = await admin.from('cron_keys').select('value').eq('name', 'pay_remind').maybeSingle();
  if (!k || req.headers.get('x-cron-key') !== k.value) return json({ error: 'forbidden' }, 403);

  const carts = await remindCarts();
  const now = Date.now();
  const { data: rows } = await admin.from('orders')
    .select('id,user_id,total,payment_method,payment_submitted_at,payment_reminders,payment_reminded_at')
    .eq('payment_status', 'pending').lt('payment_submitted_at', new Date(now - 30 * 60e3).toISOString()).lt('payment_reminders', 3);
  const due = (rows || []).filter((o) => o.payment_reminders === 0 || (o.payment_reminded_at && now - new Date(o.payment_reminded_at).getTime() > 3 * 3600e3));
  if (!due.length) return json({ due: 0, carts });

  const claimed: typeof due = [];
  for (const o of due) {
    const { data: c } = await admin.from('orders').update({ payment_reminders: o.payment_reminders + 1, payment_reminded_at: new Date().toISOString() })
      .eq('id', o.id).eq('payment_reminders', o.payment_reminders).eq('payment_status', 'pending').select('id');
    if (c?.length) claimed.push(o);
  }
  if (!claimed.length) return json({ due: 0, carts });

  const fmt = (n: number) => Number(n).toLocaleString('fr-FR') + ' MRU';
  const age = (t: string) => { const m = Math.round((now - new Date(t).getTime()) / 60e3); return m < 60 ? m + ' د' : Math.floor(m / 60) + ' س'; };
  const lines = claimed.map((o) => `• ${o.id.slice(0, 8).toUpperCase()} · ${o.payment_method} · ${fmt(o.total)} · منذ ${age(o.payment_submitted_at)}`);

  // المدير والموظفون
  const { data: st } = await admin.from('profiles').select('id').in('role', ['admin', 'staff']);
  await deliver((st || []).map((x) => x.id), (l) => ({
    title: l === 'fr' ? `${claimed.length} paiement(s) à vérifier` : `${claimed.length} دفع ينتظر التحقق`,
    body: l === 'fr' ? 'Ouvrez « Paiements à vérifier »' : 'افتح «دفعات تنتظر التحقق»', url: SITE + 'admin.html', tag: 'pay-remind',
  }), 'pay_remind_staff', claimed.map((o) => o.id.slice(0, 8)).join(','));

  // واتساب للمالك
  const waPhone = Deno.env.get('WA_PHONE'), waKey = Deno.env.get('WA_APIKEY');
  let wa = false;
  if (waPhone && waKey) {
    const text = `اشريلي: تذكير — ${claimed.length} دفع ينتظر التحقق\n${lines.join('\n')}\n${SITE}admin.html`;
    try { const r = await fetch(`https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(waPhone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(waKey)}`); wa = r.ok; } catch { wa = false; }
  }

  // الزبون: رسالة طمأنة مرة واحدة
  for (const o of claimed.filter((x) => x.payment_reminders === 0 && x.user_id)) {
    const code = o.id.slice(0, 8).toUpperCase();
    await deliver([o.user_id], (l) => ({
      title: (l === 'fr' ? 'Commande ' : 'طلب ') + code,
      body: l === 'fr' ? 'Votre paiement est en cours de vérification, nous confirmons très vite.' : 'دفعك قيد التحقق، سنؤكّد طلبك قريباً جداً.',
      url: SITE + '?v=orders', tag: 'pay-' + o.id,
    }), 'pay_remind_customer', o.id);
  }
  return json({ reminded: claimed.length, whatsapp: wa, carts });
});
