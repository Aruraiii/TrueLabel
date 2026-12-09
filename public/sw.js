/* TrueLabel Service Worker — Static Asset & Grocery-Aisle Offline Resilience */
const CACHE_NAME = 'truelabel-shell-v8';
const STATIC_ASSETS = [
  '/css/tailwind.min.css',
  '/css/style.css',
  '/js/truelabel-theme-scroll.js',
  '/js/truelabel-compare-tray.js',
  '/js/truelabel-actions.js',
  '/js/truelabel-offline.js',
  '/js/truelabel-barcode-decoder.js',
  '/js/truelabel-barcode-scanner.js',
  '/js/truelabel-barcode-lazy.js',
  '/js/truelabel-food-picker.js',
  '/js/truelabel-nutrition-builder.js',
  '/js/truelabel-serving-scaler.js',
  '/images/logo-mark.png',
  '/images/logo-wordmark.png',
  '/favicon.png',
];

const PRIVATE_PREFIXES = [
  '/personal',
  '/diet',
  '/dashboard',
  '/admin',
  '/community/reports',
  '/auth',
  '/safety/documents/upload',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache private or authenticated routes in shared SW HTTP cache
  if (PRIVATE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    return;
  }

  // Cache-first for static CSS/JS/images
  if (
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/js/') ||
    url.pathname.startsWith('/images/') ||
    url.pathname === '/favicon.png'
  ) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Network-first for public HTML (catalog & product dossiers) with offline snapshot fallback
  if (
    req.headers.get('accept')?.includes('text/html') &&
    (url.pathname === '/' || url.pathname.startsWith('/catalog'))
  ) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.status === 200 && res.headers.get('cache-control')?.includes('public')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req)),
    );
  }
});
