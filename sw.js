const CACHE_NAME = 'dnd-cache-v35';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './manifest.webmanifest', './icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.includes('cloud-api.yandex.net')) return;
  e.respondWith(
    caches.match(e.request).then(resp => {
      if (resp) return resp;
      return fetch(e.request).then(net => {
        if (e.request.mode === 'navigate') {
          const copy = net.clone();
          caches.open(CACHE_NAME).then(c => c.put('./index.html', copy));
        }
        return net;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
