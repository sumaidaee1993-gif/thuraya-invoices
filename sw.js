// نحفظ شكل البرنامج بس حتى يفتح بسرعة. الفواتير ما تنحفظ هنا أبداً، وكل طلبات Supabase تروح للسيرفر مباشرة
const C='shell-3',F=['./','manifest.webmanifest','icon-192.png','icon-512.png','logo.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  const k=r.mode==='navigate'?'./':r;
  e.respondWith(fetch(r).then(x=>{if(x.ok){const y=x.clone();e.waitUntil(caches.open(C).then(c=>c.put(k,y)))}return x}).catch(()=>caches.match(k).then(x=>x||Response.error())))});
