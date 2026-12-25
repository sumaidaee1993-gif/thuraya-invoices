'use strict';
// القراءة المجانية: Tesseract يشتغل على الجهاز نفسه، بدون نت ولا اشتراك. أضعف من الذكاء الاصطناعي.
let ocrWorker = null, ocrProgress = () => {};
const ocrPath = name => new URL('vendor/ocr/' + name, location.href).href;
async function getWorker() {
  if (ocrWorker) return ocrWorker;
  if (!window.Tesseract) await new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'vendor/ocr/tesseract.min.js';
    s.onload = ok; s.onerror = () => no(new Error('ما گدرت أحمل محرك القراءة')); document.head.append(s);
  });
  const w = await Tesseract.createWorker(['ara', 'eng'], 1, {
    workerPath: ocrPath('worker.min.js'), corePath: ocrPath('').replace(/\/$/, ''), langPath: ocrPath('').replace(/\/$/, ''),
    logger: m => { if (m.status === 'recognizing text') ocrProgress(m.progress); },
  });
  // عمود واحد من النص حتى يبقى كل سطر من الجدول سطر واحد
  await w.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
  return ocrWorker = w;
}
async function ocrRead(files, onProgress) {
  if (files.some(f => f.type === 'application/pdf')) throw new Error('القراءة المجانية للصور فقط، صوّر الورقة');
  const w = await getWorker();
  let text = '';
  for (const [i, f] of files.entries()) {
    ocrProgress = p => onProgress(`الصفحة ${i + 1} من ${files.length}: ${Math.round(p * 100)}%`);
    const canvas = enhanced(await loadImage(f));
    text += (await w.recognize(canvas)).data.text + '\n';
  }
  return text;
}
const stopOcr = async () => { const w = ocrWorker; ocrWorker = null; await w?.terminate(); };
