'use strict';
// شاشة السكانر: تجهّز صور القائمة (تدوير، قص، توضيح) قبل ما تنقرا
const loadImage = async file => {
  const img = await createImageBitmap(file).catch(() => { throw new Error('ما گدرت أفتح الصورة، جرب صيغة JPG'); });
  const k = Math.min(1, 2576 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
};
function rotated(src) {
  const c = document.createElement('canvas'); c.width = src.height; c.height = src.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(src, 0, 0);
  return c;
}
function cropped(src, r) {
  const c = document.createElement('canvas'); c.width = Math.round(r.w); c.height = Math.round(r.h);
  c.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}
const grays = c => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, g = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return g;
};
// «توضيح»: رمادي مع شد التباين حتى الورق يبيض والحبر يسود
function enhanced(src) {
  const c = cropped(src, { x: 0, y: 0, w: src.width, h: src.height }), g = grays(c), hist = new Array(256).fill(0);
  for (const v of g) hist[v]++;
  const at = part => { let n = 0; for (let v = 0; v < 256; v++) if ((n += hist[v]) >= g.length * part) return v; return 255; };
  const lo = at(0.02), hi = Math.max(lo + 40, at(0.7));
  const x = c.getContext('2d'), img = x.createImageData(c.width, c.height);
  for (let i = 0; i < g.length; i++) { img.data.fill((g[i] - lo) * 255 / (hi - lo), i * 4, i * 4 + 3); img.data[i * 4 + 3] = 255; }
  x.putImageData(img, 0, 0);
  return c;
}
// تباين لابلاس على نسخة صغيرة: رقم قليل يعني الصورة مهزوزة أو مو واضحة
function blurry(src) {
  const k = 800 / Math.max(src.width, src.height), c = document.createElement('canvas');
  c.width = Math.max(3, Math.round(src.width * k)); c.height = Math.max(3, Math.round(src.height * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const g = grays(c), w = c.width; let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < c.height - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += l; s2 += l * l; n++;
  }
  return s2 / n - (s / n) ** 2 < 60;
}

// ترجع ملفات جاهزة للقراءة، أو null إذا المستخدم لغى
function openScanner(first = []) {
  return new Promise(done => {
    const pages = [];
    let cur = 0, sel = null, result = null;
    const box = document.createElement('dialog');
    box.className = 'scanner';
    box.innerHTML = `<h2>📄 سكانر القائمة</h2>
      <div class="row"><button data-a="shot" class="pri">📷 صورة صفحة</button><button data-a="pick">🖼 من الصور أو PDF</button></div>
      <input type="file" data-i="shot" accept="image/*" capture="environment" hidden><input type="file" data-i="pick" accept="image/*,application/pdf" multiple hidden>
      <div class="thumbs"></div><p class="warn-t" data-warn hidden></p><div class="stage"></div>
      <div class="row tools"><button data-a="rotate">⟳ تدوير</button><button data-a="crop">✂ قص المحدد</button><button data-a="enhance">✨ توضيح</button><button data-a="undo">↩ الأصل</button><button data-a="remove" class="bad">🗑 حذف</button></div>
      <p class="mut">للقص: اسحب بإصبعك أو بالماوس على الجزء المطلوب وبعدين «قص المحدد».</p>
      <div class="foot"><button data-a="close">إلغاء</button><button data-a="read" class="pri">قراءة القائمة</button></div>`;
    const q = s => box.querySelector(s);
    function show() {
      const p = pages[cur]; sel = null;
      q('.thumbs').replaceChildren(...pages.map((pg, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = i === cur ? 'on' : '';
        if (pg.pdf) b.textContent = 'PDF'; else { const im = new Image(); im.src = pg.thumb; im.alt = `صفحة ${i + 1}`; b.append(im); }
        b.onclick = () => { cur = i; show(); };
        return b;
      }));
      const stage = q('.stage'); stage.replaceChildren();
      q('.tools').hidden = !p; q('[data-a=read]').disabled = !pages.length;
      const warn = q('[data-warn]'); warn.hidden = !p?.blur;
      warn.textContent = '⚠ هذي الصورة مو واضحة. الأحسن تعيد تصويرها بإضاءة أحسن وإيد ثابتة.';
      for (const b of box.querySelectorAll('[data-a=rotate],[data-a=crop],[data-a=enhance],[data-a=undo]')) b.disabled = !p || !!p.pdf;
      if (!p) { stage.innerHTML = '<p class="empty">صوّر القائمة أو اختار ملف. خلي الورقة مستوية وتملي الإطار.</p>'; return; }
      if (p.pdf) { stage.innerHTML = '<p class="empty">ملف PDF جاهز للقراءة</p>'; return; }
      const view = cropped(p.canvas, { x: 0, y: 0, w: p.canvas.width, h: p.canvas.height }), x = view.getContext('2d');
      stage.append(view);
      let start = null;
      const pos = e => { const r = view.getBoundingClientRect(); return { x: Math.min(view.width, Math.max(0, (e.clientX - r.left) * view.width / r.width)), y: Math.min(view.height, Math.max(0, (e.clientY - r.top) * view.height / r.height)) }; };
      view.onpointerdown = e => { start = pos(e); view.setPointerCapture(e.pointerId); };
      view.onpointerup = view.onpointercancel = () => { start = null; };
      view.onpointermove = e => {
        if (!start) return;
        const at = pos(e);
        sel = { x: Math.min(start.x, at.x), y: Math.min(start.y, at.y), w: Math.abs(at.x - start.x), h: Math.abs(at.y - start.y) };
        x.drawImage(p.canvas, 0, 0); x.strokeStyle = '#f0a020'; x.lineWidth = view.width / 200; x.strokeRect(sel.x, sel.y, sel.w, sel.h);
      };
    }
    const set = (p, canvas) => { p.canvas = canvas; p.thumb = canvas.toDataURL('image/jpeg', 0.5); };
    async function add(files) {
      for (const f of files) {
        if (pages.length >= 8) { toast('الحد 8 صفحات بالقراءة الواحدة', true); break; }
        if (f.type === 'application/pdf') pages.push({ pdf: f });
        else {
          const canvas = await loadImage(f), p = { original: canvas, blur: blurry(canvas) };
          set(p, canvas); pages.push(p);
        }
        cur = pages.length - 1;
      }
      show();
    }
    const acts = {
      shot: () => q('[data-i=shot]').click(), pick: () => q('[data-i=pick]').click(),
      rotate: () => { set(pages[cur], rotated(pages[cur].canvas)); show(); },
      crop: () => {
        if (!sel || sel.w < 40 || sel.h < 40) return toast('حدد الجزء المطلوب أولاً', true);
        set(pages[cur], cropped(pages[cur].canvas, sel)); show();
      },
      enhance: () => { set(pages[cur], enhanced(pages[cur].canvas)); show(); },
      undo: () => { set(pages[cur], pages[cur].original); show(); },
      remove: () => { pages.splice(cur, 1); cur = Math.max(0, cur - 1); show(); },
      close: () => box.close(),
      read: async () => {
        result = await Promise.all(pages.map((p, i) => p.pdf || new Promise(ok => p.canvas.toBlob(b => ok(new File([b], `page-${i + 1}.jpg`, { type: 'image/jpeg' })), 'image/jpeg', 0.9))));
        box.close();
      },
    };
    box.addEventListener('click', guard(async e => { const b = e.target.closest('[data-a]'); if (b) await acts[b.dataset.a](); }));
    box.querySelectorAll('[data-i]').forEach(i => i.onchange = guard(async () => { const f = [...i.files]; i.value = ''; await add(f); }));
    box.addEventListener('close', () => { box.remove(); done(result); });
    document.body.append(box); box.showModal(); show();
    guard(add)(first);
  });
}
