/* اشريلي — صورة «قصة» (Story 1080×1920) لمنتج: الصورة + الاسم + السعر + الواجهة + كود التخفيض + الرابط
   ChriliStory.share({ name, price, image, star, code, percent, url, lang, toast })
   تُشارك مباشرة (Snapchat / TikTok / WhatsApp…) إن سمح الهاتف، وإلا تُحمَّل الصورة ويُنسخ الرابط. */
(function () {
  const W = 1080, H = 1920, NAVY = '#14213D', GOLD = '#D9A93F', INK = '#1B1B1B';

  function loadImg(src) {
    return new Promise((res) => {
      if (!src) return res(null);
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => res(im); im.onerror = () => res(null);
      im.src = src + (src.includes('?') ? '&' : '?') + 'story=1';   // نسخة جديدة مع CORS
    });
  }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function lines(ctx, text, max, n) {
    const words = String(text || '').split(/\s+/).filter(Boolean), out = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width <= max || !cur) cur = t; else { out.push(cur); cur = w; } }
    if (cur) out.push(cur);
    if (out.length > n) { out.length = n; out[n - 1] = out[n - 1].replace(/\s*\S*$/, '') + '…'; }
    return out;
  }

  async function draw(o) {
    try { if (document.fonts) { await Promise.race([Promise.all(['600 60px "Readex Pro"', '700 60px "Readex Pro"'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 1500))]); } } catch (e) {}
    const fr = o.lang === 'fr', F = '"Readex Pro","Tajawal",system-ui,sans-serif';
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.direction = fr ? 'ltr' : 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    // الخلفية
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, NAVY); g.addColorStop(1, '#0B1226');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // الشعار
    ctx.fillStyle = GOLD; ctx.font = '700 64px ' + F; ctx.fillText(fr ? 'Chrili' : 'اشريلي', W / 2, 150);
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = '400 34px ' + F;
    ctx.fillText(fr ? 'La vitrine de ' + o.star : 'من واجهة ' + o.star, W / 2, 215);
    // بطاقة الصورة
    const cx = 90, cy = 280, cw = W - 180, ch = 900;
    ctx.save(); rr(ctx, cx, cy, cw, ch, 48); ctx.fillStyle = '#fff'; ctx.fill(); ctx.clip();
    const im = await loadImg(o.image);
    if (im) {
      const k = Math.min((cw - 60) / im.width, (ch - 60) / im.height), w = im.width * k, h = im.height * k;
      ctx.drawImage(im, cx + (cw - w) / 2, cy + (ch - h) / 2, w, h);
    } else {
      ctx.strokeStyle = '#B8AE9A'; ctx.lineWidth = 10; ctx.lineJoin = 'round';
      const s = 14, ox = W / 2 - 12 * s, oy = cy + ch / 2 - 13 * s;
      ctx.beginPath(); ctx.moveTo(ox + 5 * s, oy + 8 * s); ctx.lineTo(ox + 19 * s, oy + 8 * s); ctx.lineTo(ox + 18 * s, oy + 20 * s); ctx.lineTo(ox + 6 * s, oy + 20 * s); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.arc(ox + 12 * s, oy + 8 * s, 3 * s, Math.PI, 0); ctx.stroke();
    }
    ctx.restore();
    // الاسم
    ctx.fillStyle = '#fff'; ctx.font = '600 58px ' + F;
    let y = cy + ch + 110;
    for (const l of lines(ctx, o.name, W - 160, 2)) { ctx.fillText(l, W / 2, y); y += 74; }
    // السعر
    const price = Number(o.price || 0).toLocaleString('fr-FR') + ' MRU';
    ctx.fillStyle = GOLD; ctx.font = '700 92px Montserrat,' + F; ctx.direction = 'ltr';
    ctx.fillText(price, W / 2, y + 60); ctx.direction = fr ? 'ltr' : 'rtl';
    y += 130;
    // كود التخفيض
    if (o.code && Number(o.percent) > 0) {
      const t = fr ? `Code ${o.code} : -${Number(o.percent)} %` : `كود ${o.code} = خصم \u2066${Number(o.percent)}%\u2069`;
      ctx.font = '600 46px ' + F; const tw = ctx.measureText(t).width + 80;
      rr(ctx, (W - tw) / 2, y, tw, 90, 45); ctx.fillStyle = GOLD; ctx.fill();
      ctx.fillStyle = NAVY; ctx.fillText(t, W / 2, y + 62); y += 130;
    }
    // الرابط
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = '500 36px ' + F;
    ctx.fillText(fr ? 'Commandez sur l’appli Chrili' : 'اطلبه من تطبيق اشريلي', W / 2, H - 150);
    ctx.fillStyle = GOLD; ctx.font = '600 38px Montserrat,' + F; ctx.direction = 'ltr';
    ctx.fillText(String(o.url || '').replace(/^https?:\/\//, '').slice(0, 60), W / 2, H - 90);
    return c;
  }

  async function share(o) {
    const fr = o.lang === 'fr', toast = o.toast || (() => {});
    toast(fr ? 'Préparation de l’image…' : 'جارٍ تجهيز الصورة…');
    let blob;
    try { const c = await draw(o); blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); } catch (e) { blob = null; }
    if (!blob) return toast(fr ? 'Impossible de créer l’image' : 'تعذّر تجهيز الصورة');
    const file = new File([blob], 'chrili-story.jpg', { type: 'image/jpeg' });
    const text = (o.code && Number(o.percent) > 0 ? (fr ? `Code ${o.code} : -${Number(o.percent)} % ` : `كود ${o.code} خصم ${Number(o.percent)}% `) : '') + o.url;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    // بديل: تحميل الصورة ونسخ الرابط
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'chrili-story.jpg';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    try { await navigator.clipboard.writeText(text); } catch (e) {}
    toast(fr ? 'Image enregistrée, lien copié : publiez-la en story' : 'حُفظت الصورة ونُسخ الرابط: انشرها في القصة');
  }
  window.ChriliStory = { share, draw };
})();
