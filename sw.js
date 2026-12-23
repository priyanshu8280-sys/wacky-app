// Offline: keep the app's files, serve them first, refresh them in the background
const CACHE = 'wacky-1.15.0-3f113c3d';
const FILES = ['./', 'index.html', 'ring.html', 'web.js', 'web-after.js', 'desktop.css', 'cloud.js', 'frame.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
// Other apps live on the same site (github.io): only Wacky's own old copies are removed
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('wacky-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Online: always the newest files. Offline: the saved copy.
  // check with the server every time (no stale copy from the browser's own cache)
  const req = e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(fetch(req).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || caches.match('index.html'))));
});
// Tapping the "alarm ringing" notification opens Wacky (never another app on the same site, like plnr.)
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const scope = self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(w => w.url.startsWith(scope));
    if (c) { c.postMessage('focus'); return c.focus(); }
    return self.clients.openWindow(scope);
  }));
});
