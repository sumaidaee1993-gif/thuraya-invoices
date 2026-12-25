// منطق البيع والمخزن والحسابات. كل الدوال ما تغيّر الحالة، ترجّع قائمة التغييرات حتى تنحفظ دفعة وحدة.
// الكميات بالمخزن دائماً بأصغر وحدة (شريط)، والمبالغ دينار صحيح.
(function (root) {
'use strict';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const day = d => { const x = d ? new Date(d) : new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return day(x); };
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const fail = m => { throw new Error(m); };
const int = (v, name, min = 0) => { const n = Number(v); if (!Number.isInteger(n) || n < min) fail(`قيمة غير صحيحة: ${name}`); return n; };
const upb = p => Math.max(1, p.unitsPerBox || 1);

const batchesOf = (s, pid) => s.batches.filter(b => b.productId === pid && b.qty > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
// المنتهي ما ينباع
const stock = (s, pid, today = day()) => sum(batchesOf(s, pid).filter(b => b.expiry > today), b => b.qty);
const qtyText = (p, units) => {
  if (upb(p) === 1) return `${units} علبة`;
  const b = Math.floor(units / upb(p)), r = units % upb(p);
  return [b ? `${b} علبة` : '', r || !b ? `${r} شريط` : ''].filter(Boolean).join(' و ');
};
const unitPrice = (p, unit) => unit === 'box' ? p.sellBox : (p.sellStrip || Math.ceil(p.sellBox / upb(p)));

function makeSale(s, { lines, discount = 0, paid, customerId = '', userId = '', now = new Date().toISOString() }) {
  if (!lines || !lines.length) fail('السلة فارغة');
  const today = day(now), touched = new Map();
  const items = lines.map(l => {
    const p = s.products.find(x => x.id === l.productId) || fail('المادة غير موجودة');
    const qty = int(l.qty, 'الكمية', 1), price = int(l.price ?? unitPrice(p, l.unit), 'السعر');
    let need = qty * (l.unit === 'box' ? upb(p) : 1);
    const units = need, alloc = [];
    for (const b0 of batchesOf(s, p.id)) {
      if (!need) break;
      if (b0.expiry <= today) continue;
      const b = touched.get(b0.id) || { ...b0 };
      const take = Math.min(need, b.qty);
      if (!take) continue;
      b.qty -= take; need -= take; touched.set(b.id, b);
      alloc.push({ batchId: b.id, units: take, cost: b.costUnit });
    }
    if (need) fail(`الكمية ما تكفي: ${p.name} (المتوفر ${qtyText(p, stock(s, p.id, today))})`);
    return { productId: p.id, name: p.name, unit: upb(p) === 1 ? 'box' : l.unit, qty, price, units, alloc, returned: 0 };
  });
  const sub = sum(items, i => i.qty * i.price);
  discount = int(discount, 'الخصم');
  if (discount > sub) fail('الخصم أكبر من المبلغ');
  const total = sub - discount;
  paid = paid === undefined || paid === '' ? total : int(paid, 'الواصل');
  if (paid > total) paid = total;
  if (paid < total && !customerId) fail('البيع بالدين يحتاج اختيار زبون');
  const no = s.sales.reduce((m, x) => Math.max(m, x.no), 0) + 1;
  const sale = { id: uid(), no, date: now, userId, customerId, items, sub, discount, total, paid };
  return { sale, changes: [['sales', sale], ...[...touched.values()].map(b => ['batches', b])] };
}

// الدين المتبقي على فاتورة بيع بعد الراجع (بدون التسديدات العامة)
const saleDebt = (s, sale) => sale.total - sale.paid - sum(s.returns.filter(r => r.saleId === sale.id), r => r.debtCut);

function makeReturn(s, { saleId, qtys, userId = '', now = new Date().toISOString() }) {
  const old = s.sales.find(x => x.id === saleId) || fail('الفاتورة غير موجودة');
  const sale = { ...old, items: old.items.map(i => ({ ...i, alloc: i.alloc.map(a => ({ ...a })) })) };
  const touched = new Map(), items = [];
  let gross = 0, cost = 0;
  sale.items.forEach((it, idx) => {
    const q = int(qtys[idx] || 0, 'كمية الراجع');
    if (!q) return;
    if (q > it.qty - it.returned) fail(`كمية الراجع أكبر من المباع: ${it.name}`);
    let units = q * (it.units / it.qty);
    for (const a of it.alloc) {
      const take = Math.min(units, a.units - (a.back || 0));
      if (!take) continue;
      a.back = (a.back || 0) + take; units -= take; cost += take * a.cost;
      const b = touched.get(a.batchId) || { ...(s.batches.find(x => x.id === a.batchId) || fail('الوجبة غير موجودة')) };
      b.qty += take; touched.set(b.id, b);
    }
    it.returned += q; gross += q * it.price;
    items.push({ idx, name: it.name, unit: it.unit, qty: q });
  });
  if (!items.length) fail('حدد كمية الراجع');
  const before = s.returns.filter(r => r.saleId === saleId);
  const done = sale.items.every(i => i.returned === i.qty);
  const share = done ? sale.total - sum(before, r => r.amount) : Math.round(gross * sale.total / (sale.sub || 1));
  const debtCut = Math.min(share, Math.max(0, saleDebt(s, sale)));
  const ret = { id: uid(), saleId, saleNo: sale.no, customerId: sale.customerId, date: now, userId, items, amount: share, debtCut, cash: share - debtCut, cost: Math.round(cost) };
  return { ret, changes: [['returns', ret], ['sales', sale], ...[...touched.values()].map(b => ['batches', b])] };
}

function makePurchase(s, { supplierId = '', invoiceNo = '', lines, paid, now = new Date().toISOString() }) {
  if (!lines || !lines.length) fail('القائمة فارغة');
  const changes = [];
  const items = lines.map(l => {
    const p = s.products.find(x => x.id === l.productId) || fail('المادة غير موجودة');
    const boxes = int(l.boxes, 'عدد العلب'), bonus = int(l.bonus || 0, 'البونص'), costBox = int(l.costBox, 'سعر الشراء');
    if (!(boxes + bonus)) fail(`الكمية صفر: ${p.name}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.expiry || '')) fail(`أدخل تاريخ النفاد: ${p.name}`);
    const units = (boxes + bonus) * upb(p);
    const batchId = uid();
    changes.push(['batches', { id: batchId, productId: p.id, batch: l.batch || '', expiry: l.expiry, qty: units, costUnit: boxes * costBox / units }]);
    return { productId: p.id, name: p.name, boxes, bonus, costBox, batch: l.batch || '', expiry: l.expiry, batchId, retBoxes: 0, retBonus: 0 };
  });
  const total = sum(items, i => i.boxes * i.costBox);
  paid = paid === undefined || paid === '' ? total : Math.min(int(paid, 'الواصل'), total);
  if (paid < total && !supplierId) fail('الشراء بالآجل يحتاج اختيار مذخر');
  const purchase = { id: uid(), date: now, supplierId, invoiceNo, items, total, paid };
  return { purchase, changes: [['purchases', purchase], ...changes] };
}

// المبلغ الباقي بذمتنا على قائمة شراء بعد المرتجع
const purchaseDebt = p => p.total - p.paid - sum(p.returns || [], r => r.debtCut);

// مرتجع للمذخر، جزئي أو كلي. qtys بنفس ترتيب مواد القائمة: { boxes, bonus }
function makePurchaseReturn(s, { purchaseId, qtys, userId = '', now = new Date().toISOString() }) {
  const old = s.purchases.find(x => x.id === purchaseId) || fail('القائمة غير موجودة');
  const purchase = { ...old, items: old.items.map(i => ({ ...i })) };
  const touched = new Map(), items = [];
  let amount = 0;
  purchase.items.forEach((it, idx) => {
    const boxes = int(qtys[idx]?.boxes || 0, 'المرتجع'), bonus = int(qtys[idx]?.bonus || 0, 'مرتجع البونص');
    if (!boxes && !bonus) return;
    if (boxes > it.boxes - (it.retBoxes || 0) || bonus > it.bonus - (it.retBonus || 0)) fail(`المرتجع أكبر من المشترى: ${it.name}`);
    const p = s.products.find(x => x.id === it.productId) || fail('المادة غير موجودة');
    const b = touched.get(it.batchId) || { ...(s.batches.find(x => x.id === it.batchId) || fail('الوجبة غير موجودة')) };
    const units = (boxes + bonus) * upb(p);
    if (units > b.qty) fail(`ما يصير ترجع أكثر من الموجود بالمخزن: ${it.name} (الموجود ${qtyText(p, b.qty)})`);
    const value = boxes * it.costBox;
    // كلفة الباقي تتعدل حتى قيمة المخزن تطابق اللي دفعناه فعلاً
    if (b.qty > units) b.costUnit = Math.max(0, b.qty * b.costUnit - value) / (b.qty - units);
    b.qty -= units; touched.set(b.id, b);
    it.retBoxes = (it.retBoxes || 0) + boxes; it.retBonus = (it.retBonus || 0) + bonus; amount += value;
    items.push({ idx, name: it.name, boxes, bonus });
  });
  if (!items.length) fail('حدد كمية المرتجع');
  const debtCut = Math.min(amount, Math.max(0, purchaseDebt(old)));
  const ret = { id: uid(), date: now, userId, items, amount, debtCut, cash: amount - debtCut };
  purchase.returns = [...(old.returns || []), ret];
  return { purchase, ret, changes: [['purchases', purchase], ...[...touched.values()].map(b => ['batches', b])] };
}

function balance(s, party) {
  const pays = sum(s.payments.filter(x => x.partyId === party.id), x => x.amount);
  const debt = party.type === 'customer'
    ? sum(s.sales.filter(x => x.customerId === party.id), x => x.total - x.paid) - sum(s.returns.filter(r => r.customerId === party.id), r => r.debtCut)
    : sum(s.purchases.filter(x => x.supplierId === party.id), purchaseDebt);
  return (party.opening || 0) + debt - pays;
}

function report(s, from, to) {
  const In = x => { const d = day(x.date); return d >= from && d <= to; };
  const sales = s.sales.filter(In), rets = s.returns.filter(In), purchases = s.purchases.filter(In), pays = s.payments.filter(In), exps = s.expenses.filter(In);
  const supRets = s.purchases.flatMap(p => p.returns || []).filter(In);
  const isCust = id => s.parties.find(p => p.id === id)?.type === 'customer';
  const revenue = sum(sales, x => x.total) - sum(rets, x => x.amount);
  const cogs = Math.round(sum(sales, x => sum(x.items, i => sum(i.alloc, a => a.units * a.cost))) - sum(rets, r => r.cost));
  const expenses = sum(exps, x => x.amount);
  const cash = sum(sales, x => x.paid) - sum(rets, r => r.cash) + sum(pays.filter(p => isCust(p.partyId)), p => p.amount)
    - sum(pays.filter(p => !isCust(p.partyId)), p => p.amount) - sum(purchases, p => p.paid) + sum(supRets, r => r.cash) - expenses;
  const top = new Map();
  for (const x of sales) for (const i of x.items) {
    const t = top.get(i.productId) || { name: i.name, units: 0, value: 0 };
    t.units += i.units; t.value += i.qty * i.price; top.set(i.productId, t);
  }
  for (const r of rets) for (const i of r.items) {
    const it = s.sales.find(x => x.id === r.saleId)?.items[i.idx], t = it && top.get(it.productId);
    if (t) { t.units -= i.qty * (it.units / it.qty); t.value -= i.qty * it.price; }
  }
  return { count: sales.length, revenue, cogs, gross: revenue - cogs, expenses, net: revenue - cogs - expenses, cash,
    purchases: sum(purchases, x => x.total) - sum(supRets, r => r.amount), top: [...top.values()].sort((a, b) => b.value - a.value).slice(0, 15) };
}

function alerts(s, days = 90, today = day()) {
  const limit = addDays(today, days);
  const live = s.products.filter(p => p.active !== false);
  const expiring = s.batches.filter(b => b.qty > 0 && b.expiry <= limit)
    .map(b => ({ ...b, product: s.products.find(p => p.id === b.productId), expired: b.expiry <= today }))
    .filter(b => b.product).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const low = live.map(p => ({ product: p, units: stock(s, p.id, today) })).filter(x => x.units <= (x.product.minStock || 0));
  return { expiring, low };
}

// تحويل القائمة المقروءة من الصورة إلى سطور مراجعة
const norm = t => String(t || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, '');
const sellFrom = (cost, markup) => Math.ceil(cost * (1 + markup / 100) / 250) * 250;
function invoiceLines(products, data, markup = 25) {
  const pos = n => Math.max(0, Math.round(Number(n) || 0));
  return data.items.map(i => {
    const byCode = i.barcode && products.find(p => p.barcode === i.barcode);
    const p = byCode || products.find(p => norm(p.name) === norm(i.name)) || products[i.match - 1];
    const boxes = pos(i.boxes), bonus = pos(i.bonus), costBox = pos(i.unit_cost) || (boxes ? pos(i.line_total / boxes) : 0);
    const warn = i.line_total > 0 && Math.abs(boxes * costBox - i.line_total) > 1 ? `المبلغ المكتوب ${i.line_total} ما يطابق الكمية × السعر` : '';
    return { productId: p ? p.id : '', printed: i.name, boxes, bonus, costBox, retBoxes: Math.min(pos(i.returned), boxes) || '', retBonus: '', batch: i.batch,
      expiry: /^\d{4}-\d{2}-\d{2}$/.test(i.expiry) ? i.expiry : '', warn,
      name: i.name, sci: i.scientific_name, barcode: i.barcode, unitsPerBox: pos(i.strips_per_box) || 1,
      sellBox: pos(i.sell_price) || (costBox ? sellFrom(costBox, markup) : '') };
  });
}

// يحول نص OCR إلى نفس شكل نتيجة الذكاء الاصطناعي. ترتيب الأعمدة مو معروف،
// فنعتمد على الحساب: كمية × سعر = مبلغ. اللي ما يتأكد بالحساب ينترك فارغ للمستخدم.
function parseOCR(text) {
  const latin = String(text).replace(/[٠-٩۰-۹]/g, d => d.charCodeAt(0) & 15).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[\u200e\u200f\u061c\u202a-\u202e|\[\]_]/g, ' ');
  const items = [];
  const iso = (y, m, d) => { y = +y < 100 ? 2000 + +y : +y; m = +m; if (m < 1 || m > 12 || y < 2020 || y > 2045) return ''; return `${y}-${String(m).padStart(2, '0')}-${String(d || new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
  for (let line of latin.split('\n')) {
    if (/المجموع|الإجمالي|الاجمالي|الصافي|total|رقم القائمة|التاريخ|هاتف/i.test(line)) continue;
    let expiry = '';
    // المبلغ والتاريخ أحياناً ينقرون ملزوقين: 2000005/2028
    line = line.replace(/(\d)((?:0[1-9]|1[0-2])[-/]20\d\d)\b/, '$1 $2');
    line = line.replace(/\b(20\d\d)[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b/, (all, y, m, d) => (expiry = iso(y, m, d)) ? ' ' : all);
    if (!expiry) line = line.replace(/\b(?:(\d{1,2})[-/.])?(\d{1,2})[-/.](20\d\d|\d\d)\b/, (all, d, m, y) => (expiry = iso(y, m, d)) ? ' ' : all);
    const nums = [], words = [];
    for (const t of line.split(/\s+/).filter(Boolean)) {
      if (/^\d{1,3}(,\d{3})+$|^\d+(\.\d+)?$/.test(t)) nums.push(Number(t.replace(/,/g, '')));
      else if (/[\p{L}]{2,}|\d+[\p{L}%]+/u.test(t)) words.push(t);
    }
    if (!words.some(w => /\p{L}{3,}/u.test(w)) || nums.length + (expiry ? 1 : 0) < 2) continue;
    let found = null;
    for (let a = 0; a < nums.length && !found; a++) for (let b = 0; b < nums.length && !found; b++) for (let c = 0; c < nums.length; c++) {
      const [q, price, total] = [nums[a], nums[b], nums[c]];
      if (a !== b && b !== c && a !== c && Number.isInteger(q) && q > 0 && q < price && price >= 100 && q * price === total) { found = { q, price, total, used: [a, b, c] }; break; }
    }
    // العيار مكتوب منفصل عن الاسم (مثل 500) يبقى ويا الاسم
    const strength = found ? nums.filter((n, i) => !found.used.includes(i) && n >= 50) : [];
    items.push({ name: [...words, ...strength.slice(0, 1)].join(' '), scientific_name: '', barcode: '', match: 0,
      boxes: found ? found.q : 0, bonus: 0, unit_cost: found ? found.price : 0, line_total: found ? found.total : 0,
      sell_price: 0, expiry, batch: '', strips_per_box: 0, returned: 0 });
  }
  return { supplier: '', invoice_no: '', currency: '', total: 0, is_return_note: false, items };
}
// أقرب مادة موجودة لاسم مقروء بيه أخطاء، بشرط نفس أرقام العيار
function fuzzyMatch(products, name) {
  const grams = t => { const n = norm(t), g = new Set(); for (let i = 0; i < n.length - 1; i++) g.add(n.slice(i, i + 2)); return g; };
  const digits = t => (String(t).match(/\d{2,}/g) || []).join();  // رقم مفرد غالباً غلطة قراءة (l ← 1)
  const a = grams(name); let best = 0, score = 0.75;
  products.forEach((p, i) => {
    const b = grams(p.name); let same = 0;
    for (const x of a) if (b.has(x)) same++;
    const s = 2 * same / (a.size + b.size || 1);
    if (s >= score && digits(p.name) === digits(name)) { score = s; best = i + 1; }
  });
  return best;
}

// ينشئ المواد الجديدة ويسجل الشراء سوية: يا الكل ينحفظ يا ولا شي
function makeDraftPurchase(s, draft) {
  const products = [...s.products], added = [];
  const lines = draft.lines.map(l => {
    if (l.productId) return l;
    const name = String(l.name || '').trim(), sellBox = Number(l.sellBox), units = Number(l.unitsPerBox);
    if (!name) fail('اكتب اسم المادة الجديدة');
    if (!(sellBox > 0)) fail(`اكتب سعر البيع: ${name}`);
    if (!Number.isInteger(units) || units < 1) fail(`عدد الأشرطة غير صحيح: ${name}`);
    let p = added.find(x => norm(x.name) === norm(name));
    if (!p) {
      const barcode = l.barcode && !products.some(x => x.barcode === l.barcode) ? l.barcode : '';
      p = { id: uid(), name, sci: l.sci || '', barcode, unitsPerBox: units, sellBox: Math.round(sellBox), sellStrip: 0, minStock: 2 * units, location: '', active: true };
      products.push(p); added.push(p);
    }
    return { ...l, productId: p.id };
  });
  const qtys = lines.map(l => ({ boxes: int(l.retBoxes || 0, 'المرتجع'), bonus: int(l.retBonus || 0, 'مرتجع البونص') }));
  const back = lines.reduce((t, l, n) => t + qtys[n].boxes * Number(l.costBox), 0);
  const total = sum(lines, l => Number(l.boxes) * Number(l.costBox));
  // المرتجع وقت الاستلام ينقص من اللي ندفعه للمذخر
  let { paid } = draft;
  if (draft.supplierId) paid = paid === undefined || paid === '' ? total - back : Math.min(paid, total - back);
  const r = makePurchase({ ...s, products }, { ...draft, paid, lines });
  let { purchase } = r, changes = [...added.map(p => ['products', p]), ...r.changes];
  if (qtys.some(q => q.boxes || q.bonus)) {
    const state = { ...s, products, purchases: [purchase], batches: r.changes.filter(c => c[0] === 'batches').map(c => c[1]) };
    const rr = makePurchaseReturn(state, { purchaseId: purchase.id, qtys, now: purchase.date });
    purchase = rr.purchase;
    const fixed = new Map([...changes, ...rr.changes].map(c => [c[0] + c[1].id, c]));
    changes = [...fixed.values()];
  }
  return { purchase, added: added.length, changes };
}

// CSV يفتح بالإكسل
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = [[]]; let cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.replace(/\r$/, ''));
  return rows.filter(r => r.some(x => x.trim()));
}
// النص اللي يبدي بـ = + - @ يتنفذ كمعادلة بالإكسل، لذلك نسبقه بفاصلة
const toCSV = rows => '\uFEFF' + rows.map(r => r.map(v => {
  let t = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}).join(',')).join('\r\n');

const api = { uid, day, addDays, sum, upb, stock, batchesOf, qtyText, unitPrice, makeSale, makeReturn, makePurchase, makePurchaseReturn, purchaseDebt, makeDraftPurchase, invoiceLines, parseOCR, fuzzyMatch, norm, saleDebt, balance, report, alerts, parseCSV, toCSV };
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
