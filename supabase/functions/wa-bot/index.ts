// اشريلي — روبوت واتساب (WhatsApp Cloud API من Meta)
// يجيب الزبائن تلقائياً: طلباتي · الدفع · التوصيل · التحدث مع شخص.
// النشر مع إيقاف "Verify JWT" (Meta تستدعيه مباشرة).
// الأسرار (Supabase ← Edge Functions ← Secrets) يضعها المالك بنفسه:
//   META_WA_TOKEN     = رمز الوصول الدائم (System User token)
//   META_WA_PHONE_ID  = معرّف رقم الهاتف (Phone number ID)
//   META_WA_VERIFY    = كلمة تختارها أنت، تُكتب أيضاً في إعداد Webhook عند Meta
//   META_APP_SECRET   = App secret (للتحقق من أن الرسائل آتية فعلاً من Meta)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendPush } from './webpush.ts';

const GRAPH = 'https://graph.facebook.com/v22.0';
const SITE = 'https://chrili.pages.dev/';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const ok = (b: unknown = 'ok', s = 200) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status: s });

async function validSignature(raw: string, header: string | null) {
  const secret = Deno.env.get('META_APP_SECRET');
  if (!secret) return true; // تُفعَّل الحماية تلقائياً عند وضع السر
  if (!header?.startsWith('sha256=')) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw)));
  const hex = Array.from(sig).map((b) => b.toString(16).padStart(2, '0')).join('');
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let d = 0; for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}

async function send(to: string, body: Record<string, unknown>) {
  const token = Deno.env.get('META_WA_TOKEN'), pid = Deno.env.get('META_WA_PHONE_ID');
  if (!token || !pid) return false;
  const r = await fetch(`${GRAPH}/${pid}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...body }),
  });
  return r.ok;
}
const sendText = (to: string, text: string) => send(to, { type: 'text', text: { body: text, preview_url: false } });

function menu(to: string, fr: boolean) {
  return send(to, {
    type: 'interactive',
    interactive: {
      type: 'list',
      header: { type: 'text', text: 'اشريلي · Chrili' },
      body: { text: fr ? 'Bonjour ! Comment pouvons-nous vous aider ?' : 'مرحباً بك في اشريلي! كيف نقدر نساعدك؟' },
      footer: { text: fr ? 'Écrivez « menu » à tout moment' : 'اكتب «قائمة» في أي وقت' },
      action: {
        button: fr ? 'Choisir' : 'اختر',
        sections: [{ title: fr ? 'Services' : 'الخدمات', rows: [
          { id: 'orders', title: fr ? 'Mes commandes' : 'طلباتي', description: fr ? 'État de vos dernières commandes' : 'حالة آخر طلباتك' },
          { id: 'pay', title: fr ? 'Paiement' : 'الدفع', description: 'Bankily · Masrvi · Sedad' },
          { id: 'delivery', title: fr ? 'Livraison' : 'التوصيل', description: fr ? 'Prix et délais' : 'السعر والمدة' },
          { id: 'human', title: fr ? 'Parler à quelqu\u2019un' : 'التحدث مع شخص', description: fr ? 'Un membre de l\u2019équipe vous répond' : 'يرد عليك أحد من الفريق' },
        ] }],
      },
    },
  });
}

const ST: Record<string, [string, string]> = {
  new: ['جديد، قيد المراجعة', 'nouvelle, en cours de vérification'],
  confirmed: ['مؤكَّد وقيد التجهيز', 'confirmée, en préparation'],
  shipping: ['في الطريق إليك', 'en route vers vous'],
  delivered: ['تم التوصيل', 'livrée'],
  cancelled: ['ملغى', 'annulée'],
};
const PS: Record<string, [string, string]> = {
  unpaid: ['غير مدفوع', 'non payée'], pending: ['الدفع قيد التحقق', 'paiement en vérification'],
  paid: ['مدفوع', 'payée'], rejected: ['لم نجد الدفع', 'paiement introuvable'],
};
const fmt = (n: number) => Number(n).toLocaleString('fr-FR') + ' MRU';

async function settings() {
  const { data } = await db.from('app_settings').select('key,value');
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}

async function alertStaff(phone: string, name: string, text: string) {
  const { data: v } = await db.from('push_config').select('public_key,private_jwk').eq('id', 1).maybeSingle();
  const { data: st } = await db.from('profiles').select('id').in('role', ['admin', 'staff']);
  const ids = (st || []).map((x) => x.id);
  if (!v || !ids.length) return;
  const { data: subs } = await db.from('push_subs').select('id,endpoint,p256dh,auth,lang').in('user_id', ids);
  await Promise.all((subs || []).map((s) => sendPush(s, JSON.stringify({
    title: s.lang === 'fr' ? 'Client WhatsApp à rappeler' : 'زبون واتساب يطلب التحدث',
    body: `${name || ''} +${phone} · ${text.slice(0, 80)}`, url: `https://wa.me/${phone}`, tag: 'wa-' + phone,
  }), v, SITE).catch(() => 0)));
}

async function handle(m: Record<string, any>, contactName: string) {
  const from: string = m.from; // ex. 22236369979
  const text: string = m.type === 'text' ? String(m.text?.body || '') :
    m.type === 'interactive' ? String(m.interactive?.list_reply?.id || m.interactive?.button_reply?.id || '') : '';
  const fr = /[a-zà-ÿ]{3,}/i.test(text) && !/[\u0600-\u06FF]/.test(text);
  await db.from('wa_messages').insert({ wa_id: from, direction: 'in', body: text.slice(0, 2000), kind: m.type });
  const t = text.trim().toLowerCase();
  const local = from.startsWith('222') ? from.slice(3) : from;

  let choice = '';
  if (['orders', '1', '١', 'طلباتي', 'commande', 'commandes', 'mes commandes'].includes(t) || /طلب|commande/.test(t)) choice = 'orders';
  else if (['pay', '2', '٢'].includes(t) || /دفع|بنكيلي|bankily|masrvi|sedad|paiement|payer/.test(t)) choice = 'pay';
  else if (['delivery', '3', '٣'].includes(t) || /توصيل|livraison|livrer/.test(t)) choice = 'delivery';
  else if (['human', '4', '٤'].includes(t) || /شخص|مسؤول|humain|quelqu|agent|conseiller/.test(t)) choice = 'human';

  if (choice === 'orders') {
    const { data: p } = await db.from('profiles').select('id,full_name').eq('phone', local).maybeSingle();
    if (!p) return sendText(from, fr
      ? `Aucun compte Chrili n'est lié à ce numéro. Créez votre compte ici : ${SITE}`
      : `لا يوجد حساب في اشريلي بهذا الرقم. أنشئ حسابك من هنا: ${SITE}`);
    const { data: os } = await db.from('orders').select('id,status,payment_status,total,created_at').eq('user_id', p.id).order('created_at', { ascending: false }).limit(3);
    if (!os?.length) return sendText(from, fr ? `Vous n'avez pas encore de commande. Découvrez les vitrines : ${SITE}` : `ما عندك طلبات بعد. تصفّح الواجهات: ${SITE}`);
    const L = fr ? 1 : 0;
    const lines = os.map((o) => `• ${o.id.slice(0, 8).toUpperCase()} · ${fmt(o.total)}\n  ${ST[o.status]?.[L] || o.status} · ${PS[o.payment_status]?.[L] || ''}`);
    return sendText(from, (fr ? 'Vos dernières commandes :\n' : 'آخر طلباتك:\n') + lines.join('\n') + `\n\n${fr ? 'Détails' : 'التفاصيل'} : ${SITE}?v=orders`);
  }
  if (choice === 'pay') {
    const s = await settings();
    const rows = [['Bankily', s.pay_bankily], ['Masrvi', s.pay_masrvi], ['Sedad', s.pay_sedad]].filter((x) => x[1] && x[1] !== '0').map((x) => `• ${x[0]} : ${x[1]}`).join('\n');
    return sendText(from, fr
      ? `Paiement :\n${rows}\n• Ou à la livraison, en espèces au livreur.\n\nAprès le paiement, envoyez la capture d'écran dans l'app (Mes commandes). Nous vérifions et confirmons rapidement.`
      : `الدفع:\n${rows}\n• أو نقداً عند التوصيل للموصّل.\n\nبعد الدفع أرسل صورة الشاشة من التطبيق (طلباتي)، ونتحقق ونؤكّد بسرعة.`);
  }
  if (choice === 'delivery') {
    const s = await settings();
    const free = Number(s.free_shipping_from || 0);
    return sendText(from, fr
      ? `Livraison : ${fmt(Number(s.shipping_fee || 120))}${free ? `, offerte dès ${fmt(free)} d'achat` : ''}.\nDélai : sous 24 h. Vous recevez une notification quand la commande est en route.\nAstuce : utilisez « Ma position » lors de la commande pour une livraison plus rapide.`
      : `التوصيل: ${fmt(Number(s.shipping_fee || 120))}${free ? `، ومجاني ابتداءً من ${fmt(free)}` : ''}.\nالمدة: خلال 24 ساعة، ويصلك إشعار لما يكون الطلب في الطريق.\nنصيحة: استعمل «موقعي» عند الطلب ليصلك أسرع.`);
  }
  if (choice === 'human') {
    await alertStaff(from, contactName, text);
    return sendText(from, fr ? 'Merci ! Un membre de l\u2019équipe Chrili vous répond ici très vite.' : 'شكراً! أحد من فريق اشريلي سيرد عليك هنا قريباً جداً.');
  }
  return menu(from, fr);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    const verify = Deno.env.get('META_WA_VERIFY');
    if (verify && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === verify)
      return ok(url.searchParams.get('hub.challenge') || '');
    return ok('forbidden', 403);
  }
  if (req.method !== 'POST') return ok('method', 405);
  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) return ok('bad signature', 401);
  try {
    const body = JSON.parse(raw);
    for (const e of body.entry || []) for (const c of e.changes || []) {
      const v = c.value || {};
      const name = v.contacts?.[0]?.profile?.name || '';
      for (const m of v.messages || []) {
        const { data: seen } = await db.from('wa_messages').select('id').eq('msg_id', m.id).maybeSingle();
        if (seen) continue;
        await db.from('wa_messages').insert({ wa_id: m.from, direction: 'meta', body: '', kind: 'id', msg_id: m.id });
        await handle(m, name);
      }
    }
  } catch (_) { /* نرد دائماً 200 حتى لا تعيد Meta الإرسال */ }
  return ok();
});
