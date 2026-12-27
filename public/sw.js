// Offline shell.
//
// Strategy matters here. The engraver and the icons are large and effectively
// immutable, so they are served from cache first. Everything else the app is
// made of is fetched from the network first and only falls back to cache when
// the network is gone - otherwise a redeploy would leave people on a stale app
// until someone remembered to bump a version string by hand.

const VERSION = 'notawrite-v20';
const APP_CACHE = `${VERSION}-app`;
const BIG_CACHE = `${VERSION}-static`;

const SHELL = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/app.js',
  './js/model/beams.js', './js/ink/personal.js', './js/ink/phrase.js', './js/ink/review.js', './js/ink/check.js', './js/ink/continuous.js',
  './version.json', './vendor/verovio-toolkit-wasm.js', './js/ink/pencil.js', './js/ink/inkcanvas.js',
  './js/ink/recognize.js', './js/ink/classify.js', './js/ink/features.js', './js/ink/model.json',
  './js/model/rational.js', './js/model/score.js', './js/model/ops.js', './js/model/history.js',
  './js/model/templates.js',
  './js/render/mei.js', './js/render/engraver.js', './js/render/musicxml.js', './js/render/mxl.js',
  './js/ui/editor.js', './js/ui/pdf.js', './js/ui/entry.js','./js/ui/workspace.js', './js/ui/practice.js', './js/audio/playback.js', './js/audio/media.js',
];

// Big and version-pinned: fetch once, then always from cache.
const IMMUTABLE = /\/(vendor|icons)\//;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== APP_CACHE && k !== BIG_CACHE).map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (!hit && cacheName === BIG_CACHE) { const bundled = await caches.match(request); if (bundled) return bundled; }
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
  return res;
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // The API is never cached: a stale score list is worse than none.
  if (url.pathname.startsWith('/api/')) return;

  if (url.origin !== location.origin || IMMUTABLE.test(url.pathname)) {
    event.respondWith(cacheFirst(request, BIG_CACHE).catch(() => fetch(request)));
    return;
  }

  event.respondWith(networkFirst(request, APP_CACHE));
});
