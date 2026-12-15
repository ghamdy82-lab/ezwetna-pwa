const CACHE_NAME = 'ezwetna-v43';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/register.html',
  '/admin.html',
  '/style.css?v=4.3',
  '/app.js?v=4.3',
  '/manifest.json',
  '/admin-manifest.json',
  '/icons/logo.png.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of STATIC_ASSETS) {
        try {
          await cache.add(asset);
        } catch (err) {}
      }
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;

  // الشبكة أولاً لكل الملفات لضمان ظهور أي تحديث فوراً، والكاش يشتغل عند انقطاع الإنترنت فقط
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});