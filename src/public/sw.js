// The Healing Cabin shares this origin (guylerxd.github.io) and the Cache Storage with us,
// so only caches with our own prefix may be cleaned up.
const CACHE_PREFIX = 'my-recipes-';
const CACHE_NAME = `${CACHE_PREFIX}v41`; // v41: Mochi insights + photos of my dishes; v40: calm recipe cards redesign + Mochi icon; v39: Cheetos in my foods; v38: ten more foods in my foods; v37: my foods open as a dropdown; v36: my foods, a personal library of single foods; v35: one sheet row per meal, items in one cell, totals; v34: saving a meal never marks it eaten, only the planner's ✓ does; v33: removing an eaten meal removes it from the log and the sheet; v32: an eaten meal can move to another date; v31: shares go straight to index.html, add-recipe is no longer cached; v30: serving units (see v28); v29: the recipe builder uses Sonnet; v28: serving units (slice, spoon, bowl) on import; v27: Claude's monthly limit is a reminder, not a block; v26: an empty or failed page falls back to the saved copy; v25: never cache empty files
const CORE_ASSETS = [
  './',
  './index.html',
  './recipe-tags.js?v=10',
  './gemini-client.js?v=9',
  './claude-client.js?v=3',
  './ai-router.js?v=3',
  './recipe-finder.js?v=1',
  './cook-mode.js?v=3',
  './cooking-tips.js?v=2',
  './food-log.js?v=6',
  './mochi-insights.js?v=1',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
  './icons/mochi.svg'
];

/**
 * A response worth keeping: 200 from our own origin with a body. GitHub Pages once served
 * some files as empty 200s; caching one would keep the app broken after the site was fixed.
 */
async function isUsable(response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return false;
  const body = await response.clone().arrayBuffer();
  return body.byteLength > 0;
}

async function cacheIfUsable(request, response) {
  if (!(await isUsable(response))) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response.clone());
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(CORE_ASSETS.map(async (asset) => {
      const response = await fetch(asset, { cache: 'reload' });
      // A bad core file fails the install, so the previous (working) worker and cache stay.
      if (!(await isUsable(response))) throw new Error(`Bad core asset: ${asset}`);
      await cache.put(asset, response);
    }));
    await self.skipWaiting();
  })());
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

  // Shares from installs whose manifest still points at ./add-recipe: send them straight to the app.
  // GitHub Pages answers /add-recipe with a 301 to /add-recipe/, which a navigation cannot use from here.
  if (/\/add-recipe\/?(index\.html)?$/.test(url.pathname)) {
    event.respondWith(Response.redirect(new URL('index.html' + url.search, self.registration.scope).href, 303));
    return;
  }

  // Daily pantry snapshot must always be fresh: let the page's own fetch hit the network.
  if (url.pathname.endsWith('/pantry.json')) return;

  // Network first for HTML navigation and Web Share Target GET requests.
  // An offline network, an error page or an empty page all fall back to the saved copy.
  if (event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html') || url.pathname.includes('add-recipe')) {
    event.respondWith((async () => {
      let networkResponse = null;
      try {
        networkResponse = await fetch(event.request);
        if (await isUsable(networkResponse)) {
          cacheIfUsable(event.request, networkResponse);
          return networkResponse;
        }
      } catch (e) {
        // offline: use the saved copy below
      }
      const cached = (await caches.match(event.request, { ignoreSearch: true })) || (await caches.match('./index.html'));
      // Nothing saved yet (first visit): show whatever the network gave, so a real 404 still reads as one.
      return cached || networkResponse || Response.error();
    })());
    return;
  }

  // Stale while revalidate for static assets
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        cacheIfUsable(event.request, networkResponse);
        return networkResponse;
      }).catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
