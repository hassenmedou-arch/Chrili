// اشريلي — إشعارات الهاتف (Web Push)
// actions: key · test · new_order/payment_submitted (customer, own order) · order/payment/new_product (staff)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { newVapidKeys, sendPush } from './webpush.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const SUBJECT = 'https://chrili.pages.dev';
const SITE = 'https://chrili.pages.dev/';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function vapid() {
  const { data } = await admin.from('push_config').select('public_key,private_jwk').eq('id', 1).maybeSingle();
  if (data) return data;
  const k = await newVapidKeys();
  await admin.from('push_config').upsert({ id: 1, ...k }, { onConflict: 'id', ignoreDuplicates: true });
  const { data: again } = await admin.from('push_config').select('public_key,private_jwk').eq('id', 1).single();
  return again;
}

const ST: Record<string, [string, string]> = {
  confirmed: ['تم تأكيد طلبك وهو قيد التجهيز', 'Votre commande est confirmée et en préparation'],
  shipping: ['استلمنا طلبك وهو الآن في الطريق إليك', 'Votre commande a été récupérée et est en route'],
  delivered: ['تم توصيل طلبك. شكراً لك', 'Votre commande a été livrée. Merci'],
  cancelled: ['تم إلغاء طلبك', 'Votre commande a été annulée'],
};

async function deliver(userIds: string[], msg: (lang: string) => { title: string; body: string; url: string; tag: string }, kind: string, ref: string) {
  if (!userIds.length) return { sent: 0, failed: 0 };
  const v = await vapid();
  const { data: subs } = await admin.from('push_subs').select('id,endpoint,p256dh,auth,lang').in('user_id', userIds);
  let sent = 0, failed = 0;
  await Promise.all((subs || []).map(async (s) => {
    try {
      const st = await sendPush(s, JSON.stringify(msg(s.lang || 'ar')), v, SUBJECT);
      if (st === 404 || st === 410) { await admin.from('push_subs').delete().eq('id', s.id); failed++; }
      else if (st >= 200 && st < 300) sent++; else failed++;
    } catch { failed++; }
  }));
  await admin.from('push_log').insert({ kind, ref, sent, failed });
  return { sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'key') return json({ key: (await vapid()).public_key });

    // everything else: caller identity from their JWT
    const auth = req.headers.get('Authorization') || '';
    const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: u } = await user.auth.getUser();
    if (!u?.user) return json({ error: 'غير مسجّل' }, 401);

    if (body.action === 'test') {
      const r = await deliver([u.user.id], (l) => ({ title: 'اشريلي', body: l === 'fr' ? 'Les notifications fonctionnent' : 'الإشعارات تعمل', url: SITE, tag: 'test' }), 'test', u.user.id);
      return json(r);
    }

    // ---- customer-triggered: new order / payment submitted (only for the caller's own order) ----
    if (body.action === 'new_order' || body.action === 'payment_submitted') {
      const { data: o } = await admin.from('orders').select('id,user_id,total,customer_name,address,payment_method,payment_ref,payment_proof,payment_status,notified_at,created_at,order_items(celebrity_id)').eq('id', body.order_id).maybeSingle();
      if (!o || o.user_id !== u.user.id) return json({ error: 'غير مسموح' }, 403);
      const code = o.id.slice(0, 8).toUpperCase();
      const amount = Number(o.total).toLocaleString('fr-FR') + ' MRU';
      if (body.action === 'new_order') {
        if (o.notified_at || Date.now() - new Date(o.created_at).getTime() > 15 * 60e3) return json({ sent: 0, skipped: 'done' });
        const { data: claimed } = await admin.from('orders').update({ notified_at: new Date().toISOString() }).eq('id', o.id).is('notified_at', null).select('id');
        if (!claimed?.length) return json({ sent: 0, skipped: 'done' });
      } else {
        if (o.payment_status !== 'pending') return json({ sent: 0 });
        const { count } = await admin.from('push_log').select('id', { count: 'exact', head: true }).eq('kind', 'payment_submitted').eq('ref', o.id);
        if (count) return json({ sent: 0, skipped: 'done' });
      }
      const { data: st } = await admin.from('profiles').select('id').in('role', ['admin', 'staff']);
      const celebIds = [...new Set((o.order_items || []).map((i: { celebrity_id: string | null }) => i.celebrity_id).filter(Boolean))];
      const { data: owners } = celebIds.length ? await admin.from('celebrities').select('owner_id').in('id', celebIds) : { data: [] };
      const staffIds = (st || []).map((x) => x.id);
      const ownerIds = (owners || []).map((x: { owner_id: string | null }) => x.owner_id).filter(Boolean) as string[];
      const isPay = body.action === 'payment_submitted';
      const r1 = await deliver(staffIds, (l) => ({
        title: isPay ? (l === 'fr' ? 'Paiement à vérifier ' : 'دفع للتحقق ') + code : (l === 'fr' ? 'Nouvelle commande ' : 'طلب جديد ') + code,
        body: isPay ? `${o.payment_method} · ${o.payment_ref || (l === 'fr' ? 'capture jointe' : 'صورة مرفقة')} · ${amount}` : `${o.customer_name || ''} · ${amount}`,
        url: SITE + 'admin.html', tag: 'adm-' + o.id + (isPay ? '-pay' : ''),
      }), body.action, o.id);
      if (!isPay && ownerIds.length) await deliver(ownerIds, (l) => ({ title: l === 'fr' ? 'Nouvelle commande' : 'طلب جديد في واجهتك', body: (l === 'fr' ? 'Commande ' : 'طلب ') + code, url: SITE + 'merchant.html', tag: 'cel-' + o.id }), 'celeb_order', o.id);
      // WhatsApp to the owner (CallMeBot) — needs Supabase secrets WA_PHONE (222XXXXXXXX) and WA_APIKEY
      const waPhone = Deno.env.get('WA_PHONE'), waKey = Deno.env.get('WA_APIKEY');
      let wa = false;
      if (waPhone && waKey) {
        let proofUrl = '';
        if (isPay && o.payment_proof) { const { data: su } = await admin.storage.from('payment-proofs').createSignedUrl(o.payment_proof, 7 * 86400); proofUrl = su?.signedUrl || ''; }
        const text = isPay ? `اشريلي: دفع للتحقق — طلب ${code}\n${o.payment_method}${o.payment_ref ? ' · رقم العملية ' + o.payment_ref : ''}\nالمبلغ ${amount}${proofUrl ? '\nصورة الدفع: ' + proofUrl : ''}`
                           : `اشريلي: طلب جديد ${code}\n${o.customer_name || ''}\n${o.address || ''}\nالمبلغ ${amount}`;
        try { const r = await fetch(`https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(waPhone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(waKey)}`); wa = r.ok; } catch { wa = false; }
      }
      return json({ ...r1, whatsapp: wa });
    }

    // الموصّل المسند إليه الطلب يستطيع إبلاغ الزبون بحالة طلبه فقط (action 'order')
    let isDriver = false;
    if (body.action === 'order') {
      const { data: od } = await admin.from('orders').select('driver_id').eq('id', body.order_id).maybeSingle();
      isDriver = !!od && od.driver_id === u.user.id;
    }
    const { data: staff } = await user.rpc('is_staff');
    if (!staff && !isDriver) return json({ error: 'غير مسموح' }, 403);

    if (body.action === 'payment') {
      const { data: o } = await admin.from('orders').select('id,user_id,payment_status').eq('id', body.order_id).maybeSingle();
      if (!o || !o.user_id || !['paid', 'rejected'].includes(o.payment_status)) return json({ sent: 0 });
      const code = o.id.slice(0, 8).toUpperCase(), ok = o.payment_status === 'paid';
      return json(await deliver([o.user_id], (l) => ({ title: (l === 'fr' ? 'Commande ' : 'طلب ') + code,
        body: ok ? (l === 'fr' ? 'Paiement reçu. Merci' : 'وصلنا الدفع، شكراً لك') : (l === 'fr' ? 'Paiement introuvable, vérifiez et renvoyez la capture' : 'لم نجد الدفع، تأكّد وأعد إرسال صورة الدفع'),
        url: SITE + '?v=orders', tag: 'pay-' + o.id }), 'payment', o.id + ':' + o.payment_status));
    }

    if (body.action === 'order') {
      const { data: o } = await admin.from('orders').select('id,user_id,status').eq('id', body.order_id).maybeSingle();
      if (!o || !o.user_id || !ST[o.status]) return json({ sent: 0 });
      const code = o.id.slice(0, 8).toUpperCase();
      return json(await deliver([o.user_id], (l) => ({ title: (l === 'fr' ? 'Commande ' : 'طلب ') + code, body: ST[o.status][l === 'fr' ? 1 : 0], url: SITE + '?v=orders', tag: 'order-' + o.id }), 'order', o.id + ':' + o.status));
    }

    if (body.action === 'new_product') {
      const { data: p } = await admin.from('products').select('id,name,celebrity_id,active,review_status').eq('id', body.product_id).maybeSingle();
      if (!p || !p.active || p.review_status !== 'approved') return json({ sent: 0 });
      // anti-spam: one alert per star every 2 hours
      const since = new Date(Date.now() - 2 * 3600e3).toISOString();
      const { count } = await admin.from('push_log').select('id', { count: 'exact', head: true }).eq('kind', 'new_product').eq('ref', p.celebrity_id).gte('created_at', since);
      if (count) return json({ sent: 0, skipped: 'recent' });
      const { data: c } = await admin.from('celebrities').select('name').eq('id', p.celebrity_id).single();
      const { data: f } = await admin.from('celeb_follows').select('user_id').eq('celebrity_id', p.celebrity_id);
      const ids = (f || []).map((x) => x.user_id);
      return json(await deliver(ids, (l) => ({
        title: c?.name || 'اشريلي',
        body: l === 'fr' ? 'Nouveau dans sa vitrine : ' + p.name : 'جديد في واجهته: ' + p.name,
        url: SITE + '?c=' + p.celebrity_id, tag: 'celeb-' + p.celebrity_id,
      }), 'new_product', p.celebrity_id));
    }
    return json({ error: 'إجراء غير معروف' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});

