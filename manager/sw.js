// يحفظ شكل التطبيق بس حتى يفتح فوراً. الفواتير ما تمر من هنا أبداً. الرقم يتغير ويه كل بناء، فتنزل النسخة الجديدة كاملة
const C = 'mgr-0d08a6a24c', F = ['./', 'manifest.webmanifest', 'logo.png', 'logo-dark.png', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'plex-400.woff2', 'plex-500.woff2', 'plex-700.woff2'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F.map(u => new Request(u, { cache: 'reload' }))))); });
// نمسح نسخ هذا التطبيق بس. الموقع القديم (shell-) والتطبيق الثاني يخزنون بنفس المكان وما إلنا علاقة بيهم
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('mgr-') && x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => { const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(C).then(c => c.match(r.mode === 'navigate' ? './' : r, { ignoreSearch: true })).then(x => x || fetch(r))); });
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || (d.appt ? 'موعد تسديد' : 'ملاحظة جديدة على فاتورة'), { body: d.body || '', tag: d.appt ? 'appt-' + d.appt : d.day ? 'day-' + d.day : 'inv-' + d.inv, renotify: true, icon: 'icon-192.png', dir: 'rtl', lang: 'ar', data: { inv: d.inv, day: d.day, appt: d.appt } }), self.navigator.setAppBadge?.(), clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage({ note: 1 })))])); });
self.addEventListener('notificationclick', e => { e.notification.close(); const n = +e.notification.data?.inv || 0, day = e.notification.data?.day, ap = e.notification.data?.appt;
  e.waitUntil(clients.matchAll({ type: 'window' }).then(async l => { const c = l[0]; if (c) { await c.focus().catch(() => {}); c.postMessage(ap ? { appt: ap } : day ? { day } : { open: n }); } else await clients.openWindow(ap ? './#appt=' + ap : day ? './#d=' + day : './#n=' + n); })); });
