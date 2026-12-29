/* App-Hülle offline verfügbar halten. Anfragen an GitHub laufen nie über den Zwischenspeicher. */
const V = 'gym-fdeb97436d', SHELL = ['./', 'gh.js', 'manifest.webmanifest', 'see-hoch.jpg', 'see-breit.jpg', 'icon-192.png', 'apple-touch-icon.png', 'manrope-300.woff2', 'manrope-400.woff2', 'manrope-500.woff2', 'manrope-600.woff2', 'manrope-700.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('gym-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/bild/')) { e.respondWith(caches.open('bilder').then(c => c.match(e.request)).then(r => r || new Response('', { status: 404 }))); return }
  if (e.request.mode === 'navigate') { e.respondWith((async () => { const c = await caches.open(V); const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put('./', r.clone()); return r }); net.catch(() => {}); try { return await Promise.race([net, new Promise((_, x) => setTimeout(x, 2500))]) } catch (x) { return (await c.match('./')) || net } })()); return }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
