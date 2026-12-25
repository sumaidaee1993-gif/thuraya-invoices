const test = require('node:test');
const assert = require('node:assert');
const C = require('../web/core.js');

const fresh = () => ({ products: [{ id: 'p', name: 'دواء', unitsPerBox: 3, sellBox: 3000, sellStrip: 1000 }], batches: [], sales: [], returns: [], purchases: [], parties: [{ id: 'c', type: 'customer', opening: 0 }, { id: 's', type: 'supplier', opening: 0 }], payments: [], expenses: [] });
const apply = (s, changes) => changes.forEach(([n, v]) => { const i = s[n].findIndex(x => x.id === v.id); i < 0 ? s[n].push(v) : s[n][i] = v; });
const now = '2026-06-01T10:00:00';
const buy = (s, boxes, expiry, extra = {}) => apply(s, C.makePurchase(s, { lines: [{ productId: 'p', boxes, costBox: 1500, expiry, ...extra }], now }).changes);

test('يبيع الأقرب نفاداً أولاً ويتجاهل المنتهي', () => {
  const s = fresh(); buy(s, 1, '2026-01-01'); buy(s, 1, '2028-01-01'); buy(s, 1, '2027-01-01');
  assert.equal(C.stock(s, 'p', '2026-06-01'), 6);
  const { sale, changes } = C.makeSale(s, { lines: [{ productId: 'p', unit: 'strip', qty: 4 }], now });
  apply(s, changes);
  assert.deepEqual(sale.items[0].alloc.map(a => a.units), [3, 1]);
  assert.equal(s.batches.find(b => b.expiry === '2027-01-01').qty, 0);
  assert.equal(sale.total, 4000);
});

test('يرفض البيع أكثر من الرصيد حتى لو على سطرين', () => {
  const s = fresh(); buy(s, 1, '2027-01-01');
  const l = { productId: 'p', unit: 'strip', qty: 2 };
  assert.throws(() => C.makeSale(s, { lines: [l, l], now }), /ما تكفي/);
  assert.equal(s.batches[0].qty, 3);
});

test('البونص ينزل كلفة الوحدة', () => {
  const s = fresh(); buy(s, 2, '2027-01-01', { bonus: 2 });
  assert.equal(s.batches[0].qty, 12);
  assert.equal(s.batches[0].costUnit, 250);
});

test('الدين والراجع مع الخصم', () => {
  const s = fresh(); buy(s, 2, '2027-01-01');
  assert.throws(() => C.makeSale(s, { lines: [{ productId: 'p', unit: 'box', qty: 1 }], paid: 0, now }), /زبون/);
  const r = C.makeSale(s, { lines: [{ productId: 'p', unit: 'box', qty: 2 }], discount: 600, paid: 1000, customerId: 'c', now });
  apply(s, r.changes);
  assert.equal(C.balance(s, s.parties[0]), 4400);
  const back = C.makeReturn(s, { saleId: r.sale.id, qtys: [1], now });
  apply(s, back.changes);
  assert.deepEqual([back.ret.amount, back.ret.debtCut, back.ret.cash], [2700, 2700, 0]);
  const rest = C.makeReturn(s, { saleId: r.sale.id, qtys: [1], now });
  apply(s, rest.changes);
  assert.deepEqual([rest.ret.amount, rest.ret.debtCut, rest.ret.cash], [2700, 1700, 1000]);
  assert.equal(C.balance(s, s.parties[0]), 0);
  assert.equal(s.batches[0].qty, 6);
  assert.throws(() => C.makeReturn(s, { saleId: r.sale.id, qtys: [1], now }), /أكبر/);
  const rep = C.report(s, '2026-06-01', '2026-06-01');
  assert.deepEqual([rep.revenue, rep.gross, rep.cash], [0, 0, -3000]);
});

test('CSV يرجع نفس القيم ويعطّل المعادلات', () => {
  assert.deepEqual(C.parseCSV(C.toCSV([['a,b', 'c"d', 5]])), [['a,b', 'c"d', '5']]);
  assert.match(C.toCSV([['=1+1']]), /'=1\+1/);
});

test('قائمة مقروءة: تطابق الموجود وتنشئ الجديد وتقترح سعر البيع', () => {
  const s = fresh();
  const item = o => ({ name: '', scientific_name: '', barcode: '', match: 0, boxes: 2, bonus: 0, unit_cost: 1000, line_total: 2000, sell_price: 0, expiry: '2027-01-31', batch: '', strips_per_box: 0, ...o });
  const lines = C.invoiceLines(s.products, { items: [item({ name: 'دَواء', match: 1 }), item({ name: 'جديد', line_total: 9999 }), item({ name: 'جديد' })] });
  assert.equal(lines[0].productId, 'p');
  assert.deepEqual([lines[1].productId, lines[1].sellBox, !!lines[1].warn], ['', 1250, true]);
  const r = C.makeDraftPurchase(s, { lines, paid: '' });
  apply(s, r.changes);
  assert.deepEqual([r.added, s.products.length, s.batches.length, r.purchase.total], [1, 2, 3, 6000]);
  assert.throws(() => C.makeDraftPurchase(s, { lines: [{ ...lines[1], name: 'آخر', sellBox: '' }] }), /سعر البيع/);
});

test('مرتجع المشتريات: جزئي وكلي، دين ونقد ومخزن', () => {
  const s = fresh();
  const line = { productId: 'p', boxes: 4, bonus: 1, costBox: 1000, expiry: '2027-01-01' };
  apply(s, C.makePurchase(s, { supplierId: 's', lines: [line], paid: 1000, now }).changes);
  const id = s.purchases[0].id, sup = s.parties[1];
  const a = C.makePurchaseReturn(s, { purchaseId: id, qtys: [{ boxes: 1 }], now }); apply(s, a.changes);
  assert.deepEqual([a.ret.debtCut, a.ret.cash, s.batches[0].qty, C.balance(s, sup)], [1000, 0, 12, 2000]);
  assert.equal(Math.round(s.batches[0].qty * s.batches[0].costUnit), 3000);
  assert.throws(() => C.makePurchaseReturn(s, { purchaseId: id, qtys: [{ boxes: 4 }] }), /أكبر/);
  const b = C.makePurchaseReturn(s, { purchaseId: id, qtys: [{ boxes: 3, bonus: 1 }], now }); apply(s, b.changes);
  assert.deepEqual([b.ret.debtCut, b.ret.cash, s.batches[0].qty, C.balance(s, sup)], [2000, 1000, 0, 0]);
  const rep = C.report(s, '2026-06-01', '2026-06-01');
  assert.deepEqual([rep.purchases, rep.cash], [0, 0]);
});

test('مرتجع وقت إدخال القائمة ينقص المدفوع', () => {
  for (const supplierId of ['s', '']) {
    const s = fresh();
    const r = C.makeDraftPurchase(s, { supplierId, paid: '', lines: [{ productId: 'p', boxes: 4, bonus: 0, costBox: 1000, expiry: '2027-01-01', retBoxes: 1 }] });
    apply(s, r.changes);
    assert.deepEqual([s.batches.length, s.batches[0].qty, C.balance(s, s.parties[1])], [1, 9, 0]);
    const d = C.day(), rep = C.report(s, d, d);
    assert.deepEqual([rep.purchases, rep.cash], [3000, -3000]);
  }
});

test('قراءة مجانية: تطلع الكمية والسعر من الحساب بأي ترتيب', () => {
  const d = C.parseOCR('مذخر الثريا\nParacetamol 500mg  ١٠  2,000  20,000  05/2028\n 1 | Amoxil cap 500 45000 9 5000 12/27\nDrug unclear 7 3000 2027-01-15\nالمجموع 65,000');
  assert.deepEqual(d.items.map(i => [i.name, i.boxes, i.unit_cost, i.expiry]), [
    ['Paracetamol 500mg', 10, 2000, '2028-05-31'], ['Amoxil cap 500', 9, 5000, '2027-12-31'], ['Drug unclear', 0, 0, '2027-01-15']]);
  const g = C.parseOCR('باراسيتول 500 10 2000 2000005/2028').items[0];
  assert.deepEqual([g.name, g.boxes, g.unit_cost, g.expiry], ['باراسيتول 500', 10, 2000, '2028-05-31']);
  assert.equal(C.fuzzyMatch([{ name: 'Paracetamol 250mg' }, { name: 'Paracetamol 500mg' }], 'Paracetamo1 500mg'), 2);
});
