'use strict';
const C = Core;
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => Math.round(n || 0).toLocaleString('en-US') + ' د.ع';
const when = d => new Date(d).toLocaleString('ar-IQ-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' });
const STORES = ['products', 'batches', 'sales', 'returns', 'purchases', 'parties', 'payments', 'expenses', 'users', 'settings'];
let db, S, user = null, page = 'pos', cart = [];

/* ---------- التخزين ---------- */
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function openDB() {
  const r = indexedDB.open('pharmacy', 1);
  r.onupgradeneeded = () => STORES.forEach(n => r.result.createObjectStore(n, { keyPath: 'id' }));
  db = await req(r);
}
async function loadState() {
  const t = db.transaction(STORES);
  const all = await Promise.all(STORES.map(n => req(t.objectStore(n).getAll())));
  S = Object.fromEntries(STORES.map((n, i) => [n, all[i]]));
}
// كل التغييرات تنحفظ سوية أو ولا وحدة
function commit(changes, { wipe } = {}) {
  return new Promise((ok, no) => {
    const t = db.transaction(STORES, 'readwrite');
    if (wipe) STORES.forEach(n => t.objectStore(n).clear());
    for (const [n, v, del] of changes) del ? t.objectStore(n).delete(v) : t.objectStore(n).put(v);
    t.oncomplete = async () => { await loadState(); ok(); };
    t.onabort = () => no(t.error || new Error('فشل الحفظ'));
  });
}
const settings = () => S.settings[0] || { id: 'main', name: 'صيدليتي', phone: '', address: '', note: 'نتمنى لكم الشفاء العاجل', expiryDays: 90, lastBackup: '' };
const isAdmin = () => user?.role === 'admin';

/* ---------- أدوات الواجهة ---------- */
let toastTimer;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 3500);
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message || String(e), true); } };
const dlg = $('#dlg');
let dlgCleanup = null;
dlg.addEventListener('close', () => { dlgCleanup?.(); dlgCleanup = null; });
function modal(html, onOk, okText = 'حفظ') {
  if (dlg.open) dlg.close();
  dlgCleanup?.(); dlgCleanup = null;
  dlg.innerHTML = `<form novalidate>${html}<div class="foot"><button type="button" data-x>إغلاق</button>${onOk ? `<button class="pri">${esc(okText)}</button>` : ''}</div></form>`;
  $('[data-x]', dlg).onclick = () => dlg.close();
  const form = $('form', dlg);
  let busy = false;
  form.onsubmit = guard(async e => {
    e.preventDefault(); if (busy || !onOk) return; busy = true;
    try { if (await onOk(Object.fromEntries(new FormData(form)), form) !== false) dlg.close(); }
    finally { busy = false; }
  });
  dlg.showModal();
  return form;
}
const confirmBox = (text, onYes) => modal(`<h2>${esc(text)}</h2>`, onYes, 'نعم');
const field = (label, name, value = '', attrs = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const num = (label, name, value = '') => field(label, name, value, 'type="number" min="0" step="1" inputmode="numeric"');
const options = (list, sel, empty) => (empty ? `<option value="">${empty}</option>` : '') + list.map(x => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
const table = (head, rows) => rows.length ? `<div class="tw"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<p class="empty">ماكو بيانات بعد</p>';
const match = (p, q) => [p.name, p.sci, p.barcode].some(v => String(v || '').toLowerCase().includes(q));

/* ---------- ملفات وطباعة (ويب / ويندوز / موبايل) ---------- */
const native = () => window.Capacitor?.isNativePlatform?.() ? window.capacitorExports : null;
async function saveFile(name, text, type) {
  const cap = native();
  if (cap) {
    const FS = cap.registerPlugin('Filesystem'), Share = cap.registerPlugin('Share');
    const { uri } = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await Share.share({ title: name, files: [uri] });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function printHTML(html) {
  $('#print').innerHTML = html;
  const cap = native();
  if (cap) await cap.registerPlugin('Printer').print();
  else window.print();
}
function receipt(sale) {
  const s = settings(), c = S.parties.find(p => p.id === sale.customerId);
  return `<h2>${esc(s.name)}</h2><p>${esc(s.address)} ${esc(s.phone)}</p><p>فاتورة ${sale.no} — ${when(sale.date)}</p>${c ? `<p>الزبون: ${esc(c.name)}</p>` : ''}
  <table><thead><tr><th>المادة</th><th>العدد</th><th>السعر</th><th>المبلغ</th></tr></thead><tbody>${sale.items.map(i => `<tr><td>${esc(i.name)}${i.unit === 'strip' ? ' (شريط)' : ''}</td><td>${i.qty}</td><td>${i.price.toLocaleString('en-US')}</td><td>${(i.qty * i.price).toLocaleString('en-US')}</td></tr>`).join('')}</tbody></table>
  ${sale.discount ? `<p>الخصم: ${money(sale.discount)}</p>` : ''}<p><b>المجموع: ${money(sale.total)}</b></p>
  ${sale.total > sale.paid ? `<p>الواصل: ${money(sale.paid)} — الباقي دين: ${money(sale.total - sale.paid)}</p>` : ''}<p>${esc(s.note)}</p>`;
}

/* ---------- قارئ الباركود بالكاميرا ---------- */
function scan(onCode) {
  const box = document.createElement('dialog');
  box.innerHTML = '<h2>وجّه الكاميرا على الباركود</h2><video playsinline muted></video><div class="foot"><button>إغلاق</button></div>';
  document.body.append(box);
  let controls, closed = false;
  const reader = new ZXing.BrowserMultiFormatReader();
  box.addEventListener('close', () => { closed = true; reader.reset(); box.remove(); });
  $('button', box).onclick = () => box.close();
  box.showModal();
  reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, $('video', box), res => {
    if (res && !closed) { box.close(); onCode(res.getText()); }
  }).catch(() => { if (!closed) { box.close(); toast('ما گدرت أشغّل الكاميرا', true); } });
}

/* ---------- الدخول ---------- */
async function hash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function newUser(name, pin, role) {
  if (!name.trim()) throw new Error('اكتب الاسم');
  if (!/^\d{4,8}$/.test(pin)) throw new Error('الرمز من 4 إلى 8 أرقام');
  const salt = C.uid();
  return { id: C.uid(), name: name.trim(), role, salt, hash: await hash(pin, salt) };
}
function loginScreen() {
  const first = !S.users.length;
  $('#app').innerHTML = `<form class="card login"><h2>${first ? 'أهلاً بيك — سوّي حساب المدير' : esc(settings().name)}</h2>
    ${first ? field('اسم الصيدلية', 'ph', 'صيدليتي') + field('اسمك', 'name') : `<label>المستخدم<select name="id">${options(S.users)}</select></label>`}
    ${field('الرمز السري (أرقام)', 'pin', '', 'type="password" inputmode="numeric" autocomplete="off"')}
    <button class="pri">${first ? 'ابدأ' : 'دخول'}</button>
    ${first ? '<button type="button" data-restore>عندي نسخة احتياطية</button>' : ''}</form>`;
  const form = $('form');
  form.onsubmit = guard(async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    if (first) {
      const u = await newUser(f.name, f.pin, 'admin');
      await commit([['users', u], ['settings', { ...settings(), name: f.ph.trim() || 'صيدليتي' }]]);
      user = u;
    } else {
      const u = S.users.find(x => x.id === f.id);
      if (await hash(f.pin, u.salt) !== u.hash) throw new Error('الرمز غلط');
      user = u;
    }
    page = 'pos'; cart = []; draw();
  });
  const r = $('[data-restore]'); if (r) r.onclick = pickBackup;
}

/* ---------- الهيكل ---------- */
const PAGES = [['pos', 'البيع'], ['products', 'المواد'], ['purchases', 'المشتريات', 1], ['sales', 'الفواتير'], ['parties', 'الديون'], ['alerts', 'التنبيهات'], ['reports', 'التقارير', 1], ['settings', 'الإعدادات', 1]];
function draw() {
  if (!user) return loginScreen();
  const a = C.alerts(S, settings().expiryDays), n = a.expiring.length + a.low.length;
  $('#app').innerHTML = `<header><b>${esc(settings().name)}</b><span>${esc(user.name)} <button data-out>خروج</button></span></header>
    <nav>${PAGES.filter(p => !p[2] || isAdmin()).map(p => `<button data-p="${p[0]}" ${p[0] === page ? 'aria-current="page"' : ''}>${p[1]}${p[0] === 'alerts' && n ? ` (${n})` : ''}</button>`).join('')}</nav><main></main>`;
  $('[data-out]').onclick = () => { user = null; cart = []; draw(); };
  $$('nav button').forEach(b => b.onclick = () => { page = b.dataset.p; draw(); });
  VIEWS[page]($('main'));
}
const VIEWS = {};

/* ---------- البيع ---------- */
VIEWS.pos = el => {
  el.innerHTML = `<div class="pos"><section class="card">
      <div class="row"><input id="q" placeholder="اسم المادة أو الباركود" autocomplete="off"><button id="cam">📷 مسح</button></div><div class="hits" id="hits"></div></section>
    <section class="card"><h2>السلة</h2><div id="lines"></div><div id="pay" class="form">
      <label>الزبون<select id="cust">${options(S.parties.filter(p => p.type === 'customer'), '', 'زبون نقدي')}</select></label>
      <label>الخصم<input id="disc" type="number" min="0" inputmode="numeric" placeholder="0"></label>
      <label>الواصل (فارغ = كامل)<input id="paid" type="number" min="0" inputmode="numeric"></label></div>
      <div class="total"><span>المجموع</span><span id="tot"></span></div>
      <div class="row"><button class="pri" id="sell">إتمام البيع</button><button id="empty" class="bad">تفريغ</button></div></section></div>`;
  const q = $('#q'), hits = $('#hits');
  const active = () => S.products.filter(p => p.active !== false);
  const total = () => {
    const t = C.sum(cart, l => l.qty * l.price) - (Number($('#disc').value) || 0);
    $('#tot').textContent = money(Math.max(0, t));
  };
  const add = p => {
    if (!C.stock(S, p.id)) return toast(`ماكو رصيد صالح: ${p.name}`, true);
    const l = cart.find(x => x.productId === p.id && x.unit === 'box' && x.price === p.sellBox);
    const unit = C.stock(S, p.id) < C.upb(p) ? 'strip' : 'box';
    if (l && unit === 'box') l.qty++; else cart.push({ productId: p.id, unit, qty: 1, price: C.unitPrice(p, unit) });
    q.value = ''; search(); lines(); q.focus();
  };
  function search() {
    const t = q.value.trim().toLowerCase();
    const list = (t ? active().filter(p => match(p, t)) : active()).slice(0, 12);
    hits.innerHTML = list.map(p => `<button type="button" class="hit" data-id="${p.id}"><span><b>${esc(p.name)}</b><small>${p.sci ? esc(p.sci) + ' · ' : ''}${C.qtyText(p, C.stock(S, p.id))}</small></span><span>${money(p.sellBox)}</span></button>`).join('')
      || `<p class="empty">${S.products.length ? 'ماكو مادة بهذا الاسم' : 'أضف المواد من «المواد» وبعدين سجّل رصيدها من «المشتريات»'}</p>`;
    $$('.hit', hits).forEach(b => b.onclick = () => add(S.products.find(p => p.id === b.dataset.id)));
  }
  function lines() {
    cart = cart.filter(l => S.products.some(p => p.id === l.productId));
    $('#lines').innerHTML = cart.map((l, i) => {
      const p = S.products.find(x => x.id === l.productId);
      return `<div class="line" data-i="${i}"><b>${esc(p.name)}</b>
        <select data-k="unit" aria-label="الوحدة">${C.upb(p) > 1 ? `<option value="box" ${l.unit === 'box' ? 'selected' : ''}>علبة</option><option value="strip" ${l.unit === 'strip' ? 'selected' : ''}>شريط</option>` : '<option value="box">علبة</option>'}</select>
        <input data-k="qty" type="number" min="1" value="${l.qty}" aria-label="العدد">
        <input data-k="price" type="number" min="0" value="${l.price}" aria-label="السعر" ${isAdmin() ? '' : 'readonly'}>
        <button type="button" class="bad" aria-label="حذف">✕</button></div>`;
    }).join('') || '<p class="empty">السلة فارغة</p>';
    $$('.line').forEach(row => {
      const l = cart[row.dataset.i];
      $$('[data-k]', row).forEach(inp => inp.oninput = () => {
        if (inp.dataset.k === 'unit') { l.unit = inp.value; l.price = C.unitPrice(S.products.find(p => p.id === l.productId), l.unit); lines(); }
        else { l[inp.dataset.k] = Number(inp.value); total(); }
      });
      $('button', row).onclick = () => { cart.splice(row.dataset.i, 1); lines(); };
    });
    total();
  }
  const byCode = code => active().find(p => p.barcode && p.barcode === code.trim());
  q.oninput = search;
  q.onkeydown = e => {
    if (e.key !== 'Enter') return;
    const t = q.value.trim().toLowerCase();
    const found = byCode(q.value) || (t && active().filter(p => match(p, t)).length === 1 && active().find(p => match(p, t)));
    if (found) add(found);
  };
  $('#cam').onclick = () => scan(code => { const p = byCode(code); p ? add(p) : toast('الباركود غير مسجل: ' + code, true); });
  $('#disc').oninput = total;
  $('#empty').onclick = () => { cart = []; lines(); };
  let busy = false;
  $('#sell').onclick = guard(async () => {
    if (busy) return; busy = true;
    try {
      const { sale, changes } = C.makeSale(S, { lines: cart, discount: Number($('#disc').value || 0), paid: $('#paid').value === '' ? '' : Number($('#paid').value), customerId: $('#cust').value, userId: user.id });
      await commit(changes); cart = []; draw();
      modal(`<h2>تم البيع — فاتورة ${sale.no}</h2><p class="total"><span>المجموع</span><span>${money(sale.total)}</span></p>`, () => printHTML(receipt(sale)), '🖨 طباعة الوصل');
    } finally { busy = false; }
  });
  search(); lines(); q.focus();
};

/* ---------- المواد ---------- */
function productForm(p = {}, done = draw) {
  const f = modal(`<h2>${p.id ? 'تعديل مادة' : 'مادة جديدة'}</h2><div class="form">
    ${field('الاسم التجاري *', 'name', p.name)}${field('الاسم العلمي', 'sci', p.sci)}
    <label>الباركود<span class="row"><input name="barcode" value="${esc(p.barcode)}"><button type="button" data-cam aria-label="مسح">📷</button></span></label>
    ${num('عدد الأشرطة بالعلبة', 'unitsPerBox', p.unitsPerBox || 1)}${num('سعر بيع العلبة *', 'sellBox', p.sellBox)}${num('سعر بيع الشريط (اختياري)', 'sellStrip', p.sellStrip || '')}
    ${num('حد التنبيه (بالعلب)', 'minBox', p.id ? Math.floor((p.minStock || 0) / C.upb(p)) : 2)}${field('مكان المادة (الرف)', 'location', p.location)}</div>`,
  async v => {
    const name = v.name.trim(), barcode = v.barcode.trim(), upb = Number(v.unitsPerBox), sellBox = Number(v.sellBox);
    if (!name) throw new Error('اكتب اسم المادة');
    if (!Number.isInteger(upb) || upb < 1) throw new Error('عدد الأشرطة لازم 1 أو أكثر');
    if (!(sellBox > 0)) throw new Error('اكتب سعر البيع');
    if (barcode && S.products.some(x => x.barcode === barcode && x.id !== p.id)) throw new Error('الباركود مسجل لمادة ثانية');
    // الرصيد محسوب بالأشرطة، تغيير التعبئة يخربه
    if (p.id && upb !== C.upb(p) && S.batches.some(b => b.productId === p.id)) throw new Error('ما يصير تغيير عدد الأشرطة لمادة إلها رصيد سابق');
    const prod = { id: p.id || C.uid(), name, sci: v.sci.trim(), barcode, unitsPerBox: upb, sellBox: Math.round(sellBox), sellStrip: Math.round(Number(v.sellStrip) || 0), minStock: (Number(v.minBox) || 0) * upb, location: v.location.trim(), active: p.active !== false };
    await commit([['products', prod]]); done(prod);
  });
  $('[data-cam]', f).onclick = () => scan(c => f.barcode.value = c);
}
function stockForm(p) {
  const bs = C.batchesOf(S, p.id);
  modal(`<h2>وجبات: ${esc(p.name)}</h2>${table(['الوجبة', 'النفاد', 'الرصيد', 'الرصيد بالأشرطة (جرد)'], bs.map(b => `<tr><td>${esc(b.batch || '—')}</td><td class="${b.expiry <= C.day() ? 'bad-t' : ''}">${b.expiry}</td><td>${C.qtyText(p, b.qty)}</td><td>${isAdmin() ? `<input type="number" min="0" name="${b.id}" value="${b.qty}">` : b.qty}</td></tr>`))}
    <p class="mut">تعديل الرقم يصحح الرصيد بعد الجرد أو يتلف المنتهي (خليه صفر).</p>`,
  isAdmin() && bs.length ? async v => {
    const changes = bs.filter(b => v[b.id] !== String(b.qty)).map(b => {
      const q = Number(v[b.id]); if (v[b.id] === '' || !Number.isInteger(q) || q < 0) throw new Error('رصيد غير صحيح');
      return ['batches', { ...b, qty: q }];
    });
    await commit(changes); draw();
  } : null);
}
const CSV_HEAD = ['الاسم', 'الاسم العلمي', 'الباركود', 'أشرطة بالعلبة', 'سعر العلبة', 'سعر الشريط', 'حد التنبيه بالعلب', 'الرف', 'الكمية بالعلب', 'سعر شراء العلبة', 'تاريخ النفاد'];
async function importCSV(text) {
  const rows = C.parseCSV(text).slice(1);
  const products = [...S.products], lines = [], changes = [];
  let added = 0, skipped = 0;
  for (const r of rows) {
    const [name, sci = '', barcode = '', u, sb, ss, min, location = '', boxes, cost, expiry = ''] = r.map(x => x.trim().replace(/^'(?=[=+\-@])/, ''));
    const upb = Math.max(1, parseInt(u) || 1), sellBox = Math.round(Number(sb));
    if (!name || !(sellBox > 0) || products.some(p => barcode ? p.barcode === barcode : p.name === name)) { skipped++; continue; }
    const p = { id: C.uid(), name, sci, barcode, unitsPerBox: upb, sellBox, sellStrip: Math.round(Number(ss) || 0), minStock: (parseInt(min) || 0) * upb, location, active: true };
    products.push(p); changes.push(['products', p]); added++;
    if (Number(boxes) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(expiry)) lines.push({ productId: p.id, qty: Number(boxes) * upb, cost: (Number(cost) || 0) / upb, expiry });
  }
  // رصيد أول مدة: وجبات مباشرة بدون قائمة شراء حتى ما يتأثر الصندوق
  for (const l of lines) changes.push(['batches', { id: C.uid(), productId: l.productId, batch: 'أول مدة', expiry: l.expiry, qty: Math.round(l.qty), costUnit: l.cost }]);
  await commit(changes); draw();
  toast(`انضافت ${added} مادة${skipped ? `، وتُركت ${skipped} (مكررة أو ناقصة)` : ''}`);
}
VIEWS.products = el => {
  el.innerHTML = `<div class="row"><input id="q" placeholder="بحث"><button class="pri" id="new">+ مادة</button>${isAdmin() ? '<button id="imp">استيراد CSV</button><button id="tpl">قالب CSV</button><input type="file" id="file" accept=".csv,text/csv" hidden>' : ''}</div><div id="out"></div>`;
  const out = () => {
    const t = $('#q').value.trim().toLowerCase();
    const list = S.products.filter(p => p.active !== false && (!t || match(p, t))).sort((a, b) => a.name.localeCompare(b.name));
    $('#out').innerHTML = table(['المادة', 'الرصيد', 'سعر العلبة', 'الرف', ''], list.slice(0, 200).map(p => `<tr data-id="${p.id}"><td><b>${esc(p.name)}</b><br><small>${esc(p.sci)}</small></td><td>${C.qtyText(p, C.stock(S, p.id))}</td><td>${money(p.sellBox)}</td><td>${esc(p.location)}</td>
      <td class="a"><button class="sm" data-a="stock">الوجبات</button>${isAdmin() ? '<button class="sm" data-a="edit">تعديل</button><button class="sm bad" data-a="del">حذف</button>' : ''}</td></tr>`))
      + (list.length > 200 ? `<p class="mut">معروض 200 من ${list.length}، استعمل البحث.</p>` : '');
    $$('[data-a]', el).forEach(b => b.onclick = () => {
      const p = S.products.find(x => x.id === b.closest('tr').dataset.id);
      if (b.dataset.a === 'stock') stockForm(p);
      else if (b.dataset.a === 'edit') productForm(p);
      else confirmBox(`حذف ${p.name}؟`, async () => { await commit([['products', { ...p, active: false, barcode: '' }]]); draw(); });
    });
  };
  $('#q').oninput = out;
  $('#new').onclick = () => productForm();
  if (isAdmin()) {
    $('#imp').onclick = () => $('#file').click();
    $('#file').onchange = guard(async e => { const f = e.target.files[0]; if (f) await importCSV(await f.text()); });
    $('#tpl').onclick = guard(() => saveFile('products-template.csv', C.toCSV([CSV_HEAD, ['باراسيتول 500', 'Paracetamol', '123456789', 2, 1000, 500, 5, 'A1', 10, 700, '2028-01-31']]), 'text/csv'));
  }
  out();
};

/* ---------- المشتريات ---------- */
function partyForm(type, p = {}, done = draw) {
  modal(`<h2>${type === 'customer' ? 'زبون' : 'مذخر'}</h2><div class="form">${field('الاسم *', 'name', p.name)}${field('الهاتف', 'phone', p.phone, 'type="tel"')}${num('دين سابق', 'opening', p.opening || 0)}</div>`, async v => {
    if (!v.name.trim()) throw new Error('اكتب الاسم');
    const party = { id: p.id || C.uid(), type, name: v.name.trim(), phone: v.phone.trim(), opening: Math.round(Number(v.opening) || 0) };
    await commit([['parties', party]]); done(party);
  });
}
const emptyDraft = () => ({ supplierId: '', invoiceNo: '', paid: '', lines: [], pages: [], retry: null });
let draft = emptyDraft();
async function scanInvoice(files) {
  const stop = new AbortController();
  modal('<h2>دا أقرا القائمة…</h2><p class="mut">ممكن تاخذ دقيقة. لا تسد البرنامج.</p>');
  dlgCleanup = () => stop.abort();
  try {
    const prods = S.products.filter(p => p.active !== false);
    const ai = !!localStorage.getItem(KEY);
    let data, text = '';
    if (ai) data = await readInvoice(files, prods, stop.signal);
    else {
      stop.signal.addEventListener('abort', () => stopOcr());
      text = await ocrRead(files, t => { const p = $('p', dlg); if (p) p.textContent = t; });
      data = C.parseOCR(text);
      data.items.forEach(i => i.match = C.fuzzyMatch(prods, i.name));
    }
    if (stop.signal.aborted) return;
    draft.text = text;
    if (!data.items.length) {
      dlgCleanup = null; draw();
      return modal(`<h2>ما گدرت أطلع مواد من الصورة</h2><p class="mut">جرب صورة أوضح ومستقيمة. هذا النص اللي انقرا:</p><textarea rows="12" readonly>${esc(text)}</textarea>`);
    }
    const lines = C.invoiceLines(prods, data, settings().markup ?? 25);
    const sup = S.parties.find(p => p.type === 'supplier' && C.norm(p.name) === C.norm(data.supplier));
    draft.lines.push(...lines);
    draft.pages.push(...files.map(f => ({ url: URL.createObjectURL(f), pdf: f.type === 'application/pdf' })));
    draft.invoiceNo ||= data.invoice_no;
    if (sup) draft.supplierId ||= sup.id; else draft.newSupplier = data.supplier.trim();
    if (!ai) draft.newSupplier = '';
    const sum = C.sum(lines, l => l.boxes * l.costBox);
    draft.notes = [
      ai ? '' : 'قراءة مجانية: راجع كل اسم ورقم وية الورقة. البونص والمذخر ورقم القائمة تدخلها بإيدك',
      data.is_return_note ? 'هذي تبين قائمة مرتجع مو شراء. لا تحفظها، سجل المرتجع من «القوائم السابقة» على القائمة الأصلية' : '',
      !['', 'IQD'].includes(data.currency.toUpperCase()) && !/دينار|د\.?ع/.test(data.currency) ? `العملة بالقائمة ${data.currency}، حوّل الأسعار للدينار` : '',
      data.total && Math.abs(sum - data.total) > 1 ? `مجموع السطور ${money(sum)} ومجموع القائمة المكتوب ${data.total}` : '',
    ].filter(Boolean);
    dlgCleanup = null; dlg.close(); draw();
    toast(`انقرت ${lines.length} مادة، راجعها وبعدين احفظ`);
  } catch (e) {
    if (stop.signal.aborted) return;
    dlgCleanup = null; dlg.close(); throw e;
  }
}
VIEWS.purchases = el => {
  const prods = S.products.filter(p => p.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  el.innerHTML = `<section class="card"><h2>قائمة شراء جديدة</h2>
    <div class="row" style="margin-bottom:10px"><button class="pri" id="shot">📄 سكانر القائمة</button>${draft.pages.length ? '<button id="orig">👁 شوف الأصل</button>' : ''}${draft.text ? '<button id="raw">📝 النص المقروء</button>' : ''}${draft.lines.length ? '<button class="bad" id="clear">تفريغ القائمة</button>' : ''}</div>
    ${draft.newSupplier && !draft.supplierId ? `<p class="warn-t">المذخر «${esc(draft.newSupplier)}» غير مسجل، راح يتسجل وية الحفظ (أو اختر من القائمة).</p>` : ''}
    ${(draft.notes || []).map(n => `<p class="warn-t">⚠ ${esc(n)}</p>`).join('')}
    <div class="row"><label>المذخر<select data-h="supplierId">${options(S.parties.filter(p => p.type === 'supplier'), draft.supplierId, 'بدون')}</select></label><button id="ns">+ مذخر</button>
      <label>رقم القائمة<input data-h="invoiceNo" value="${esc(draft.invoiceNo)}"></label></div>
    <div class="row" style="margin-top:8px"><label>أضف مادة (اكتب الاسم أو امسح الباركود)<input id="pick" list="plist" autocomplete="off"></label><datalist id="plist">${prods.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist><button id="add" class="pri">إضافة</button><button id="np">+ مادة جديدة</button></div>
    <div id="lines"></div>
    ${draft.lines.length ? '<div class="row" style="margin-top:8px"><button class="bad" id="retall">↩ القائمة كلها مرتجعة</button><button id="retnone">إلغاء المرتجع</button></div>' : ''}
    <div class="row" style="margin-top:8px"><label>الواصل (فارغ = كامل)<input data-h="paid" type="number" min="0" value="${esc(draft.paid)}"></label><div class="total"><span id="tot"></span></div><button class="pri" id="save">حفظ القائمة</button></div></section>
    <h3>القوائم السابقة</h3>${table(['التاريخ', 'المذخر', 'رقم القائمة', 'المبلغ', 'الواصل', 'المرتجع', ''], [...S.purchases].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100).map(p => `<tr><td>${when(p.date)}</td><td>${esc(S.parties.find(x => x.id === p.supplierId)?.name || '—')}</td><td>${esc(p.invoiceNo)}</td><td>${money(p.total)}</td><td>${money(p.paid)}</td><td class="warn-t">${p.returns?.length ? money(C.sum(p.returns, r => r.amount)) : ''}</td><td class="a"><button class="sm" data-v="${p.id}">عرض / إرجاع</button></td></tr>`))}`;
  const total = () => {
    const all = C.sum(draft.lines, l => (Number(l.boxes) || 0) * (Number(l.costBox) || 0));
    const back = C.sum(draft.lines, l => (Number(l.retBoxes) || 0) * (Number(l.costBox) || 0));
    $('#tot').textContent = back ? `الصافي ${money(all - back)} (مرتجع ${money(back)})` : money(all);
  };
  const lines = () => {
    $('#lines').innerHTML = draft.lines.map((l, i) => `<div class="card" data-i="${i}" style="margin-top:8px">
      ${l.printed ? `<small>${i + 1}. بالقائمة: ${esc(l.printed)}</small><label>المادة<select data-match>${options(prods, l.productId, '➕ مادة جديدة')}</select></label>` : `<b>${esc(S.products.find(p => p.id === l.productId)?.name)}</b>`}
      ${l.warn ? `<p class="warn-t">⚠ ${esc(l.warn)}</p>` : ''}
      ${l.productId ? '' : `<div class="row">${[['name', 'اسم المادة الجديدة', 'text'], ['sellBox', 'سعر بيع العلبة', 'number'], ['unitsPerBox', 'أشرطة بالعلبة', 'number']].map(([k, t, ty]) => `<label>${t}<input data-k="${k}" type="${ty}" min="0" value="${esc(l[k])}"></label>`).join('')}</div>`}
      <div class="row">
      ${[['boxes', 'علب', 'number'], ['bonus', 'بونص', 'number'], ['costBox', 'شراء العلبة', 'number'], ['expiry', 'تاريخ النفاد', 'date'], ['batch', 'رقم الوجبة', 'text'], ['retBoxes', '↩ مرتجع (علب)', 'number'], ['retBonus', '↩ مرتجع بونص', 'number']].map(([k, t, ty]) => `<label>${t}<input data-k="${k}" type="${ty}" min="0" value="${esc(l[k])}"></label>`).join('')}
      <button class="bad">✕</button></div></div>`).join('');
    $$('[data-i]', el).forEach(row => {
      const l = draft.lines[row.dataset.i];
      $$('[data-k]', row).forEach(inp => inp.oninput = () => { l[inp.dataset.k] = inp.value; total(); });
      const sel = $('[data-match]', row);
      if (sel) sel.onchange = () => { l.productId = sel.value; lines(); };
      $('button', row).onclick = () => { draft.lines.splice(row.dataset.i, 1); lines(); };
    });
    total();
  };
  const addLine = p => { draft.lines.push({ productId: p.id, boxes: '', bonus: '', costBox: '', expiry: '', batch: '' }); lines(); };
  const pickNow = () => {
    const v = $('#pick').value.trim(), p = prods.find(x => x.barcode && x.barcode === v) || prods.find(x => x.name === v);
    if (!p) return toast('اختر مادة من القائمة', true);
    $('#pick').value = ''; addLine(p);
  };
  // إذا فشلت القراءة ترجع الصفحات للسكانر وما تحتاج تعيد التصوير
  $('#shot').onclick = guard(async () => {
    const files = await openScanner(draft.retry || []);
    if (!files) return;
    draft.retry = files; await scanInvoice(files); draft.retry = null;
  });
  const raw = $('#raw');
  if (raw) raw.onclick = () => modal(`<h2>النص المقروء</h2><textarea rows="14" readonly>${esc(draft.text)}</textarea>`);
  const orig = $('#orig');
  if (orig) orig.onclick = () => modal(`<h2>القائمة الأصلية</h2>${draft.pages.map(p => p.pdf ? '<p class="mut">ملف PDF (افتحه من جهازك)</p>' : `<img src="${p.url}" alt="صفحة من القائمة" style="width:100%">`).join('')}`);
  const clear = $('#clear');
  if (clear) clear.onclick = () => confirmBox('تفريغ القائمة الحالية؟', () => { draft = emptyDraft(); draw(); });
  $$('[data-h]', el).forEach(i => i.oninput = () => draft[i.dataset.h] = i.value);
  $('#add').onclick = pickNow;
  const setReturns = all => () => { draft.lines.forEach(l => { l.retBoxes = all ? l.boxes : ''; l.retBonus = all ? l.bonus : ''; }); draw(); };
  if (draft.lines.length) { $('#retall').onclick = setReturns(true); $('#retnone').onclick = setReturns(false); }
  $('#pick').onkeydown = e => { if (e.key === 'Enter') pickNow(); };
  $('#np').onclick = () => productForm({}, p => { draw(); draft.lines.push({ productId: p.id, boxes: '', bonus: '', costBox: '', expiry: '', batch: '' }); draw(); });
  $('#ns').onclick = () => partyForm('supplier', {}, p => { draft.supplierId = p.id; draw(); });
  let busy = false;
  const save = async () => {
    if (busy) return; busy = true;
    try {
      let { supplierId } = draft; const extra = [];
      if (!supplierId && draft.newSupplier) {
        const party = { id: C.uid(), type: 'supplier', name: draft.newSupplier, phone: '', opening: 0 };
        supplierId = party.id; extra.push(['parties', party]);
      }
      const { changes, added } = C.makeDraftPurchase(S, { ...draft, supplierId, lines: draft.lines.map(l => ({ ...l, boxes: Number(l.boxes), bonus: Number(l.bonus), costBox: Number(l.costBox), retBoxes: Number(l.retBoxes), retBonus: Number(l.retBonus) })), paid: draft.paid === '' ? '' : Number(draft.paid) });
      await commit([...extra, ...changes]); draft = emptyDraft(); draw(); toast(`انحفظت القائمة وانضافت للمخزن${added ? ` (${added} مادة جديدة)` : ''}`);
    } finally { busy = false; }
  };
  $('#save').onclick = guard(() => {
    const dup = draft.invoiceNo && S.purchases.some(p => p.invoiceNo === draft.invoiceNo && p.supplierId === draft.supplierId);
    if (dup) return confirmBox(`القائمة رقم ${draft.invoiceNo} مسجلة قبل. تحفظها مرة ثانية؟`, save);
    return save();
  });
  $$('[data-v]', el).forEach(b => b.onclick = () => purchaseView(S.purchases.find(x => x.id === b.dataset.v)));
  lines();
};

function purchaseView(p) {
  const left = i => ({ boxes: i.boxes - (i.retBoxes || 0), bonus: i.bonus - (i.retBonus || 0) });
  const can = p.items.some(i => left(i).boxes + left(i).bonus > 0);
  const input = (name, max) => `<input type="number" min="0" max="${max}" name="${name}" ${max ? '' : 'disabled'} style="width:80px">`;
  const form = modal(`<h2>قائمة ${esc(p.invoiceNo)}</h2><p class="mut">${when(p.date)} — ${esc(S.parties.find(x => x.id === p.supplierId)?.name || 'بدون مذخر')}</p>
    ${table(['المادة', 'علب', 'بونص', 'سعر', 'النفاد', 'راجع سابقاً', 'أرجع علب', 'أرجع بونص'], p.items.map((i, n) => `<tr><td>${esc(i.name)}</td><td>${i.boxes}</td><td>${i.bonus}</td><td>${money(i.costBox)}</td><td>${i.expiry}</td><td>${(i.retBoxes || 0) + (i.retBonus || 0)}</td><td>${input('b' + n, left(i).boxes)}</td><td>${input('f' + n, left(i).bonus)}</td></tr>`))}
    <p>المبلغ <b>${money(p.total)}</b> · الواصل ${money(p.paid)} · الباقي ${money(C.purchaseDebt(p))}</p>
    ${can ? '<button type="button" data-all>إرجاع كلي</button>' : ''}`,
  can ? async v => {
    const { ret, changes } = C.makePurchaseReturn(S, { purchaseId: p.id, qtys: p.items.map((_, n) => ({ boxes: Number(v['b' + n] || 0), bonus: Number(v['f' + n] || 0) })), userId: user.id });
    await commit(changes); draw();
    toast(`تم المرتجع ${money(ret.amount)}: ${money(ret.debtCut)} من الدين و ${money(ret.cash)} نقد يرجعه المذخر`);
  } : null, 'تنفيذ المرتجع');
  const all = $('[data-all]', form);
  // يملي الحقول بكل الباقي، والتنفيذ يبقى بزر منفصل
  if (all) all.onclick = () => p.items.forEach((i, n) => { form['b' + n].value = left(i).boxes || ''; form['f' + n].value = left(i).bonus || ''; });
}

/* ---------- الفواتير والراجع ---------- */
function saleView(sale) {
  const left = sale.items.some(i => i.returned < i.qty);
  const form = modal(`<h2>فاتورة ${sale.no}</h2><p class="mut">${when(sale.date)} — ${esc(S.users.find(u => u.id === sale.userId)?.name)}</p>
    ${table(['المادة', 'العدد', 'السعر', 'راجع سابقاً', 'إرجاع الآن'], sale.items.map((i, n) => `<tr><td>${esc(i.name)}${i.unit === 'strip' ? ' (شريط)' : ''}</td><td>${i.qty}</td><td>${money(i.price)}</td><td>${i.returned}</td><td><input type="number" min="0" max="${i.qty - i.returned}" name="r${n}" ${i.returned < i.qty ? '' : 'disabled'} style="width:80px"></td></tr>`))}
    <p>المجموع <b>${money(sale.total)}</b> · الخصم ${money(sale.discount)} · الواصل ${money(sale.paid)}</p><button type="button" data-print>🖨 طباعة</button>`,
  left ? async v => {
    const { ret, changes } = C.makeReturn(S, { saleId: sale.id, qtys: sale.items.map((_, n) => Number(v['r' + n] || 0)), userId: user.id });
    await commit(changes); draw(); toast(`تم الإرجاع: ${money(ret.cash)} نقد${ret.debtCut ? ` و ${money(ret.debtCut)} من الدين` : ''}`);
  } : null, 'تنفيذ الإرجاع');
  $('[data-print]', form).onclick = guard(() => printHTML(receipt(sale)));
}
VIEWS.sales = el => {
  el.innerHTML = `<div class="row"><label>من<input type="date" id="from" value="${C.addDays(C.day(), -7)}"></label><label>إلى<input type="date" id="to" value="${C.day()}"></label><label>رقم الفاتورة<input id="no" type="number"></label></div><div id="out"></div>`;
  const out = () => {
    const no = Number($('#no').value), from = $('#from').value, to = $('#to').value;
    const list = S.sales.filter(s => no ? s.no === no : C.day(s.date) >= from && C.day(s.date) <= to).sort((a, b) => b.no - a.no);
    $('#out').innerHTML = table(['رقم', 'التاريخ', 'الزبون', 'المبلغ', 'الحالة', ''], list.slice(0, 300).map(s => `<tr><td>${s.no}</td><td>${when(s.date)}</td><td>${esc(S.parties.find(p => p.id === s.customerId)?.name || 'نقدي')}</td><td>${money(s.total)}</td>
      <td>${s.items.some(i => i.returned) ? '<span class="warn-t">بيها راجع</span>' : s.paid < s.total ? '<span class="warn-t">دين</span>' : 'واصلة'}</td><td class="a"><button class="sm" data-v="${s.id}">عرض / إرجاع</button></td></tr>`));
    $$('[data-v]', el).forEach(b => b.onclick = () => saleView(S.sales.find(s => s.id === b.dataset.v)));
  };
  $$('input', el).forEach(i => i.oninput = out); out();
};

/* ---------- الديون ---------- */
let partyType = 'customer';
VIEWS.parties = el => {
  const list = S.parties.filter(p => p.type === partyType).map(p => ({ p, bal: C.balance(S, p) })).sort((a, b) => b.bal - a.bal);
  el.innerHTML = `<div class="row"><button data-t="customer" class="${partyType === 'customer' ? 'pri' : ''}">الزبائن (إلنا)</button><button data-t="supplier" class="${partyType === 'supplier' ? 'pri' : ''}">المذاخر (علينا)</button><button id="new">+ إضافة</button></div>
    <p>مجموع الديون: <b>${money(C.sum(list, x => Math.max(0, x.bal)))}</b></p>
    ${table(['الاسم', 'الهاتف', 'الرصيد', ''], list.map(({ p, bal }) => `<tr data-id="${p.id}"><td>${esc(p.name)}</td><td>${esc(p.phone)}</td><td class="${bal > 0 ? 'bad-t' : ''}">${money(bal)}</td><td class="a"><button class="sm pri" data-a="pay">تسديد</button><button class="sm" data-a="edit">تعديل</button></td></tr>`))}`;
  $$('[data-t]', el).forEach(b => b.onclick = () => { partyType = b.dataset.t; draw(); });
  $('#new').onclick = () => partyForm(partyType);
  $$('[data-a]', el).forEach(b => b.onclick = () => {
    const p = S.parties.find(x => x.id === b.closest('tr').dataset.id);
    if (b.dataset.a === 'edit') return partyForm(p.type, p);
    const hist = S.payments.filter(x => x.partyId === p.id).sort((a, b) => b.date.localeCompare(a.date));
    modal(`<h2>تسديد — ${esc(p.name)}</h2><p>المتبقي: <b>${money(C.balance(S, p))}</b></p><div class="form">${num('المبلغ', 'amount')}${field('ملاحظة', 'note')}</div>
      ${hist.length ? table(['التاريخ', 'المبلغ', 'ملاحظة'], hist.slice(0, 30).map(h => `<tr><td>${when(h.date)}</td><td>${money(h.amount)}</td><td>${esc(h.note)}</td></tr>`)) : ''}`,
    async v => {
      const amount = Number(v.amount);
      if (!Number.isInteger(amount) || amount <= 0) throw new Error('اكتب المبلغ');
      if (amount > C.balance(S, p)) throw new Error('المبلغ أكبر من الدين');
      await commit([['payments', { id: C.uid(), partyId: p.id, amount, note: v.note.trim(), date: new Date().toISOString(), userId: user.id }]]); draw();
    }, 'تسجيل');
  });
};

/* ---------- التنبيهات ---------- */
VIEWS.alerts = el => {
  const days = settings().expiryDays, a = C.alerts(S, days);
  el.innerHTML = `<h2>منتهي أو قريب النفاد (خلال ${days} يوم)</h2>${table(['المادة', 'الوجبة', 'النفاد', 'الكمية'], a.expiring.map(b => `<tr><td>${esc(b.product.name)}</td><td>${esc(b.batch || '—')}</td><td class="${b.expired ? 'bad-t' : 'warn-t'}">${b.expiry}${b.expired ? ' (منتهي)' : ''}</td><td>${C.qtyText(b.product, b.qty)}</td></tr>`))}
    <h2 style="margin-top:20px">نواقص</h2>${table(['المادة', 'المتوفر', 'حد التنبيه'], a.low.map(x => `<tr><td>${esc(x.product.name)}</td><td class="bad-t">${C.qtyText(x.product, x.units)}</td><td>${C.qtyText(x.product, x.product.minStock || 0)}</td></tr>`))}`;
};

/* ---------- التقارير ---------- */
VIEWS.reports = el => {
  el.innerHTML = `<div class="row"><label>من<input type="date" id="from" value="${C.day().slice(0, 8)}01"></label><label>إلى<input type="date" id="to" value="${C.day()}"></label><button data-r="0">اليوم</button><button data-r="6">آخر 7 أيام</button><button id="exp">تصدير المبيعات CSV</button></div><div id="out"></div>
    <h3>المصاريف</h3><div class="card"><form class="row" id="ef">${num('المبلغ', 'amount')}${field('على شنو', 'note')}<button class="pri">إضافة مصروف</button></form></div><div id="elist"></div>`;
  const out = () => {
    const from = $('#from').value, to = $('#to').value, r = C.report(S, from, to);
    const value = C.sum(S.batches, b => b.qty * b.costUnit);
    $('#out').innerHTML = `<div class="stats" style="margin-top:10px">${[['المبيعات (صافي)', money(r.revenue)], ['عدد الفواتير', r.count], ['الربح الإجمالي', money(r.gross)], ['المصاريف', money(r.expenses)], ['الربح الصافي', money(r.net)], ['حركة الصندوق', money(r.cash)], ['المشتريات', money(r.purchases)], ['قيمة المخزن (شراء)', money(value)]].map(([k, v]) => `<div class="card"><small>${k}</small><b>${v}</b></div>`).join('')}</div>
      <h3>الأكثر مبيعاً</h3>${table(['المادة', 'الكمية (وحدات)', 'المبلغ'], r.top.map(t => `<tr><td>${esc(t.name)}</td><td>${t.units}</td><td>${money(t.value)}</td></tr>`))}`;
    const ex = S.expenses.filter(e => C.day(e.date) >= from && C.day(e.date) <= to).sort((a, b) => b.date.localeCompare(a.date));
    $('#elist').innerHTML = ex.length ? table(['التاريخ', 'المبلغ', 'على شنو', ''], ex.map(e => `<tr><td>${when(e.date)}</td><td>${money(e.amount)}</td><td>${esc(e.note)}</td><td class="a"><button class="sm bad" data-d="${e.id}">حذف</button></td></tr>`)) : '';
    $$('[data-d]', el).forEach(b => b.onclick = () => confirmBox('حذف المصروف؟', async () => { await commit([['expenses', b.dataset.d, true]]); draw(); }));
  };
  $$('#from,#to', el).forEach(i => i.oninput = out);
  $$('[data-r]', el).forEach(b => b.onclick = () => { $('#from').value = C.addDays(C.day(), -b.dataset.r); $('#to').value = C.day(); out(); });
  $('#ef').onsubmit = guard(async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)), amount = Number(v.amount);
    if (!Number.isInteger(amount) || amount <= 0) throw new Error('اكتب المبلغ');
    await commit([['expenses', { id: C.uid(), amount, note: v.note.trim(), date: new Date().toISOString(), userId: user.id }]]); draw();
  });
  $('#exp').onclick = guard(() => {
    const from = $('#from').value, to = $('#to').value;
    const rows = S.sales.filter(s => C.day(s.date) >= from && C.day(s.date) <= to).flatMap(s => s.items.map(i => [s.no, C.day(s.date), i.name, i.unit === 'strip' ? 'شريط' : 'علبة', i.qty, i.returned, i.price, i.qty * i.price]));
    return saveFile(`sales-${from}_${to}.csv`, C.toCSV([['الفاتورة', 'التاريخ', 'المادة', 'الوحدة', 'العدد', 'الراجع', 'السعر', 'المبلغ'], ...rows]), 'text/csv');
  });
  out();
};

/* ---------- الإعدادات والنسخ الاحتياطي ---------- */
async function backup() {
  await commit([['settings', { ...settings(), lastBackup: new Date().toISOString() }]]);
  await saveFile(`pharmacy-backup-${C.day()}.json`, JSON.stringify({ app: 'pharmacy', version: 1, data: S }), 'application/json');
}
function pickBackup() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = guard(async () => {
    const d = JSON.parse(await i.files[0].text());
    if (d.app !== 'pharmacy' || d.version !== 1 || !STORES.every(n => Array.isArray(d.data?.[n])) || !d.data.users.length) throw new Error('هذا مو ملف نسخة احتياطية صحيح');
    confirmBox('استرجاع النسخة يمسح كل البيانات الحالية. أكمل؟', async () => {
      await commit(STORES.flatMap(n => d.data[n].map(v => [n, v])), { wipe: true });
      user = null; cart = []; draw(); toast('رجعت البيانات');
    });
  });
  i.click();
}
function userForm() {
  modal(`<h2>مستخدم جديد</h2><div class="form">${field('الاسم', 'name')}${field('الرمز (أرقام)', 'pin', '', 'type="password" inputmode="numeric"')}<label>الصلاحية<select name="role"><option value="cashier">بائع</option><option value="admin">مدير</option></select></label></div>`,
    async v => { await commit([['users', await newUser(v.name, v.pin, v.role)]]); draw(); });
}
VIEWS.settings = el => {
  const s = settings();
  el.innerHTML = `<form class="card" id="af"><h2>قراءة القوائم</h2>
      <p>${localStorage.getItem(KEY) ? 'الحالية: <b>الذكاء الاصطناعي</b> (مدفوعة)' : 'الحالية: <b>المجانية</b> — على الجهاز بدون نت ولا اشتراك'}</p>
      <p class="mut">${localStorage.getItem(KEY) ? '✅ المفتاح محفوظ على هذا الجهاز' : 'اختياري لدقة أعلى: مفتاح API من platform.claude.com (حساب مدفوع حسب الاستعمال، منفصل عن اشتراك Claude). صورة القائمة وأسماء موادك تنرسل لشركة Anthropic حتى تنقرا.'}</p>
      <div class="form">${field('مفتاح API', 'key', '', 'type="password" autocomplete="off" placeholder="sk-ant-..."')}${num('نسبة الربح المقترحة للمواد الجديدة %', 'markup', s.markup ?? 25)}</div>
      <div class="foot">${localStorage.getItem(KEY) ? '<button type="button" class="bad" id="delkey">حذف المفتاح</button>' : ''}<button class="pri">حفظ</button></div></form>
    <form class="card" id="sf" style="margin-top:12px"><h2>بيانات الصيدلية</h2><div class="form">${field('الاسم', 'name', s.name)}${field('الهاتف', 'phone', s.phone)}${field('العنوان', 'address', s.address)}${field('سطر أسفل الوصل', 'note', s.note)}${num('تنبيه النفاد قبل (يوم)', 'expiryDays', s.expiryDays)}</div><div class="foot"><button class="pri">حفظ</button></div></form>
    <h3>المستخدمون</h3><button id="nu">+ مستخدم</button>${table(['الاسم', 'الصلاحية', ''], S.users.map(u => `<tr><td>${esc(u.name)}</td><td>${u.role === 'admin' ? 'مدير' : 'بائع'}</td><td class="a">${u.id === user.id ? '' : `<button class="sm bad" data-d="${u.id}">حذف</button>`}</td></tr>`))}
    <h3>النسخ الاحتياطي</h3><div class="card"><p>البيانات محفوظة على هذا الجهاز فقط. خذ نسخة كل يوم وخزّنها خارج الجهاز.<br><small>آخر نسخة: ${s.lastBackup ? when(s.lastBackup) : 'ولا مرة'}</small></p><div class="row"><button class="pri" id="bk">أخذ نسخة</button><button id="rs">استرجاع نسخة</button></div></div>`;
  $('#sf').onsubmit = guard(async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
    await commit([['settings', { ...settings(), ...v, expiryDays: Math.max(1, parseInt(v.expiryDays) || 90) }]]); draw(); toast('انحفظ');
  });
  $('#af').onsubmit = guard(async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
    if (v.key.trim()) localStorage.setItem(KEY, v.key.trim());
    await commit([['settings', { ...settings(), markup: Math.max(0, Number(v.markup) || 0) }]]); draw(); toast('انحفظ');
  });
  const dk = $('#delkey'); if (dk) dk.onclick = () => { localStorage.removeItem(KEY); draw(); };
  $('#nu').onclick = userForm;
  $$('[data-d]', el).forEach(b => b.onclick = () => confirmBox('حذف المستخدم؟', async () => { await commit([['users', b.dataset.d, true]]); draw(); }));
  $('#bk').onclick = guard(async () => { await backup(); draw(); });
  $('#rs').onclick = pickBackup;
};

/* ---------- التشغيل ---------- */
async function start() {
  await openDB(); await loadState();
  navigator.storage?.persist?.();
  draw();
}
const run = guard(start);
// نافذة وحدة بس حتى ما تتضارب الأرصدة
if (navigator.locks) navigator.locks.request('pharmacy-app', { ifAvailable: true }, lock => {
  if (!lock) { $('#app').innerHTML = '<p class="empty">البرنامج مفتوح بنافذة ثانية. سدّها وحدّث الصفحة.</p>'; return; }
  run(); return new Promise(() => {});
});
else run();
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.Capacitor?.isNativePlatform?.()) navigator.serviceWorker.register('sw.js');
