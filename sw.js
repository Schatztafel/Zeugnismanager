/* Zeugnis-Manager – Service Worker: hält die Programmdateien für die Offline-Nutzung bereit.
 * Es werden ausschließlich Programmdateien zwischengespeichert, keine Schülerdaten. */
const VERSION = 'zeugnis-manager-2026-12-06-2'; // bei jeder neuen Version erhöhen
const FILES = [
  './',
  'index.html',
  'app.html',
  'styles.css',
  'renderer.js',
  'login.js',
  'browser-api.js',
  'datensicherung.js',
  'pwa.js',
  'Anleitung.html',
  'manifest.webmanifest',
  'vendor/jspdf.umd.min.js',
  'vendor/bcrypt.min.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'fonts/inter.css',
  'fonts/inter-latin-400-normal.woff2',
  'fonts/inter-latin-ext-400-normal.woff2',
  'fonts/inter-latin-500-normal.woff2',
  'fonts/inter-latin-ext-500-normal.woff2',
  'fonts/inter-latin-600-normal.woff2',
  'fonts/inter-latin-ext-600-normal.woff2',
  'fonts/inter-latin-700-normal.woff2',
  'fonts/inter-latin-ext-700-normal.woff2'
];

self.addEventListener('install', (event) => {
  // cache: 'reload' – immer frisch vom Server holen, nicht aus dem Browser-Zwischenspeicher
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req))
  );
});
