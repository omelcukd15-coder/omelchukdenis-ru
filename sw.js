// Service Worker for OmelchukDenis.ru PWA Offline Support
const CACHE_NAME = 'omelchuk-noir-v4';

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/logonovoe.png',
  '/icons/icon-192.svg',
  '/icons/icon-512.svg',
  '/hero_mountain_noir.webp'
];

// Install Event: Precache static core assets and probe bundled Vite assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // 1. Precache static assets
      await cache.addAll(PRECACHE_ASSETS);

      // 2. Proactively parse index.html to find current hashed Vite assets
      try {
        const response = await fetch('/index.html', { cache: 'no-cache' });
        if (response.ok) {
          const html = await response.text();
          const assetMatches = html.match(/\/assets\/[a-zA-Z0-9_\-.]+\.(?:js|css)/g) || [];
          const uniqueAssets = [...new Set(assetMatches)];
          await Promise.all(
            uniqueAssets.map(async (assetUrl) => {
              try {
                const assetRes = await fetch(assetUrl);
                if (assetRes.ok) {
                  await cache.put(assetUrl, assetRes);
                }
              } catch (e) {
                console.warn('[SW] Could not precache bundle:', assetUrl, e);
              }
            })
          );
        }
      } catch (err) {
        console.warn('[SW] Bundle discovery during install failed:', err);
      }
    }).then(() => self.skipWaiting())
  );
});

// Activate Event: Cleanup stale caches and claim clients
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[SW] Deleting legacy cache:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event: Network-first for navigation, Cache-first for assets, bypass video & POST
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // 1. Only handle GET requests
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // 2. Same origin only
  if (url.origin !== self.location.origin) {
    return;
  }

  // 3. Skip Vite dev server internals and Netlify Function API calls
  if (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/.netlify/')
  ) {
    return;
  }

  // 4. Skip heavy video streaming and range requests
  if (url.pathname.endsWith('.mp4') || url.pathname.endsWith('.webm') || request.headers.has('range')) {
    return;
  }

  // 5. Navigation requests: Network-First with cached fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const fallbackHtml = await caches.match('/index.html');
          if (fallbackHtml) return fallbackHtml;
          return caches.match('/');
        })
    );
    return;
  }

  // 6. Sub-resources (assets, styles, scripts, images, fonts): Cache-First
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(request).then((networkResponse) => {
        if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
          return networkResponse;
        }
        const clone = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(request, clone);
        });
        return networkResponse;
      });
    })
  );
});
