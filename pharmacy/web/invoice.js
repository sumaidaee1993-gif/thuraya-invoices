'use strict';
// قراءة قائمة المذخر من صورة أو PDF بالذكاء الاصطناعي (Claude). النتيجة تروح للمراجعة، ما تنحفظ وحدها.
const KEY = 'ph-ai-key';   // بالجهاز فقط، وما يدخل بالنسخة الاحتياطية
const obj = props => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });
const str = { type: 'string' }, int = { type: 'integer' }, dec = { type: 'number' };
const INVOICE_SCHEMA = obj({
  supplier: str, invoice_no: str, currency: str, total: dec, is_return_note: { type: 'boolean' },
  items: { type: 'array', items: obj({
    name: str, scientific_name: str, barcode: str, match: int, boxes: int, bonus: int, unit_cost: dec, line_total: dec,
    sell_price: dec, expiry: str, batch: str, strips_per_box: int, returned: int,
  }) },
});
const PROMPT = `هذه صور قائمة شراء أدوية من مذخر في العراق (قد تكون بالعربي أو الإنكليزي، وقد تكون عدة صفحات لنفس القائمة).
استخرج كل سطر مادة بالترتيب كما هو مكتوب.
- name: اسم المادة كما هو مكتوب مع العيار والشكل.
- boxes: الكمية المشتراة بدون البونص. bonus: الكمية المجانية. unit_cost: سعر شراء العلبة الواحدة. line_total: مبلغ السطر كما هو مكتوب.
- expiry: بصيغة YYYY-MM-DD. إذا مكتوب شهر وسنة فقط فخذ آخر يوم بالشهر.
- sell_price: سعر البيع للجمهور إذا كان مطبوعاً بالقائمة.
- strips_per_box: عدد الأشرطة بالعلبة فقط إذا كان واضحاً من القائمة.
- returned: عدد العلب المؤشر عليها بالقائمة كمرتجع (مكتوب أو مشطوب بخط اليد مع ذكر الإرجاع)، وإلا 0.
- is_return_note: صح فقط إذا كانت الورقة كلها «قائمة مرتجع» وليست قائمة شراء.
- أي قيمة غير موجودة أو غير مقروءة: اتركها نصاً فارغاً أو 0. لا تخمّن الأرقام ولا التواريخ.
- match: رقم المادة من «موادي» إذا كانت نفس الدواء بنفس العيار والشكل والشركة، وإلا 0. عند الشك 0.`;

// الصور توصل هنا مجهزة ومصغرة من شاشة السكانر
async function toBlock(file) {
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(r.error); r.readAsDataURL(file); });
  return { type: file.type === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: file.type, data } };
}

async function readInvoice(files, products, signal) {
  const apiKey = localStorage.getItem(KEY);
  if (!apiKey) throw new Error('أدخل مفتاح الذكاء الاصطناعي من «الإعدادات» أولاً');
  const Anthropic = AnthropicSDK.default;
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const mine = products.map((p, i) => `${i + 1}|${p.name}${p.sci ? ' | ' + p.sci : ''}`).join('\n');
  let res;
  try {
    res = await client.beta.messages.stream({
      model: 'claude-opus-5-6',
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: INVOICE_SCHEMA } },
      messages: [{ role: 'user', content: [...await Promise.all(files.map(toBlock)), { type: 'text', text: `${PROMPT}\n\nموادي:\n${mine || '(فارغة)'}` }] }],
    }, { signal }).finalMessage();
  } catch (e) {
    if (signal?.aborted) throw new Error('تم الإلغاء');
    if (e instanceof Anthropic.AuthenticationError) throw new Error('مفتاح الذكاء الاصطناعي غلط');
    if (e instanceof Anthropic.RateLimitError) throw new Error('طلبات كثيرة، انتظر دقيقة وعيد');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('ماكو اتصال بالإنترنت');
    if (e instanceof Anthropic.APIError) throw new Error(`خطأ من خدمة الذكاء الاصطناعي (${e.status}): ${e.message}`);
    throw new Error('ما گدرت أقرا القائمة، عيد المحاولة');
  }
  if (res.stop_reason === 'max_tokens') throw new Error('القائمة طويلة، صورها على دفعات');
  if (res.stop_reason !== 'end_turn') throw new Error('ما انقرت القائمة، عيد المحاولة بصورة أوضح');
  const data = JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
  if (!data.items.length) throw new Error('ما لگيت مواد بالصورة');
  return data;
}
