// The Healing Cabin shares this origin (guylerxd.github.io) and the Cache Storage with us,
// so only caches with our own prefix may be cleaned up.
const CACHE_PREFIX = 'my-recipes-';
const CACHE_NAME = `${CACHE_PREFIX}v23`; // v23: sodium & sugar, combined meals, food log → Google Sheets
const CORE_ASSETS = [
  './',
  './index.html',
  './recipe-tags.js?v=8',
  './gemini-client.js?v=9',
  './claude-client.js?v=1',
  './ai-router.js?v=1',
  './recipe-finder.js?v=1',
  './cook-mode.js?v=1',
  './cooking-tips.js?v=2',
  './food-log.js?v=1',
  './manifest.json',
  './add-recipe',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Don't intercept cross-origin API calls (like Fly.io or external URLs)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Handle Web Share Target POST fallback (if triggered via POST)
  if (event.request.method === 'POST' && url.pathname.includes('add-recipe')) {
    event.respondWith((async () => {
      const formData = await event.request.formData();
      const title = formData.get('title') || '';
      const text = formData.get('text') || '';
      const urlParam = formData.get('url') || '';
      const params = new URLSearchParams();
      if (title) params.set('title', title);
      if (text) params.set('text', text);
      if (urlParam) params.set('url', urlParam);
      return Response.redirect(`./index.html?${params.toString()}`, 303);
    })());
    return;
  }

  if (event.request.method !== 'GET') return;

  // Daily pantry snapshot must always be fresh: let the page's own fetch hit the network.
  if (url.pathname.endsWith('/pantry.json')) return;

  // Network first for HTML navigation and Web Share Target GET requests
  if (event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html') || url.pathname.includes('add-recipe')) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        // caches.match() returns a Promise (always truthy), so the fallback must be chained, not ||'d.
        .catch(() => caches.match(event.request, { ignoreSearch: true })
          .then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Stale while revalidate for static assets
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
