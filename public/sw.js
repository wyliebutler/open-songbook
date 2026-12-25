// Songbook — Cache-First Versioned Assets + Network-First HTML/API Service Worker
const APP_VER = '1.24.1';
const CACHE_NAME = 'songbook-shell-v41';
const APP_SHELL = [
  '/',
  '/guide.html',
  `/css/styles.css?v=${APP_VER}`,
  `/js/brand-config.js?v=${APP_VER}`,
  `/js/guide.js?v=${APP_VER}`,
  `/js/chord-engine.js?v=${APP_VER}`,
  `/js/pdf-song-parser.js?v=${APP_VER}`,
  `/js/offline-db.js?v=${APP_VER}`,
  `/js/songwriter-editor.js?v=${APP_VER}`,
  `/js/app.js?v=${APP_VER}`,
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 1. API endpoints: Network-First; offline data lives in IndexedDB
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
    event.respondWith(
      fetch(request).catch(() =>
        new Response(JSON.stringify({ offline: true, error: 'Offline mode active' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );
    return;
  }

  // 2. Versioned static assets (?v=X.Y.Z), icons & vendor modules: Cache-First (0ms instant load, zero flash rewrite churn)
  const isImmutableVersioned =
    url.searchParams.has('v') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/vendor/');

  if (isImmutableVersioned) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const copy = networkRes.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
          }
          return networkRes;
        }).catch(() => caches.match(request, { ignoreSearch: true }));
      })
    );
    return;
  }

  // 3. HTML documents & manifest: Network-First when online (discovers new ?v= deploys immediately!), instant Cache Fallback offline
  event.respondWith(
    fetch(request)
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const copy = networkRes.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
        }
        return networkRes;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((cached) => cached || caches.match('/'))
      )
  );
});
