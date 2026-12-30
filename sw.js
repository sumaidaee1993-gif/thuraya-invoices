// نحفظ شكل البرنامج بس حتى يفتح بسرعة. الفواتير ما تنحفظ هنا أبداً، وكل طلبات Supabase تروح للسيرفر مباشرة
const C='shell-4',F=['./','manifest.webmanifest','icon-192.png','icon-512.png','logo.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('shell-')&&x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  if(['app/','manager/'].some(p=>u.pathname.startsWith(new URL(p,self.registration.scope).pathname)))return; // تطبيقات الآيفون إلها ملفاتها الخاصة
  const k=r.mode==='navigate'?'./':r;
  e.respondWith(fetch(r).then(x=>{if(x.ok){const y=x.clone();e.waitUntil(caches.open(C).then(c=>c.put(k,y)))}return x}).catch(()=>caches.match(k).then(x=>x||Response.error())))});
// إشعار ملاحظة على فاتورة: يطلع حتى والموقع مسدود، والضغطة تفتح الملاحظة
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}
  e.waitUntil(Promise.all([self.registration.showNotification(d.title||'ملاحظة جديدة على فاتورة',{body:d.body||'',tag:'inv-'+d.inv,renotify:true,icon:'icon-192.png',dir:'rtl',lang:'ar',data:{inv:d.inv}}),
    clients.matchAll({type:'window'}).then(l=>l.forEach(c=>c.postMessage({note:1})))]))});
self.addEventListener('notificationclick',e=>{e.notification.close();const n=+e.notification.data?.inv||0;
  e.waitUntil(clients.matchAll({type:'window'}).then(async l=>{const c=l[0];if(c){await c.focus().catch(()=>{});c.postMessage({open:n})}else await clients.openWindow('./#n='+n)}))});
