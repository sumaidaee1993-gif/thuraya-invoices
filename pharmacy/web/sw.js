// يخزن ملفات البرنامج حتى يشتغل بدون نت
const C='ph-4',F=['./','index.html','style.css','core.js','app.js','capacitor.js','vendor/zxing.min.js','vendor/anthropic.min.js','invoice.js','scanner.js','ocr.js','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('ph-')&&x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request;
  if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
  e.respondWith(fetch(r).then(x=>{if(x.ok){const y=x.clone();e.waitUntil(caches.open(C).then(c=>c.put(r,y)))}return x}).catch(()=>caches.open(C).then(c=>c.match(r,{ignoreSearch:true})).then(x=>x||Response.error())))});
