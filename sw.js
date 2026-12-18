// Service worker: rende l'app utilizzabile offline.
// Quando pubblichi una nuova versione, incrementa VERSION per aggiornare la cache.
const VERSION = 'guitarlab-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/settings.js',
  './js/theory.js',
  './js/audio.js',
  './js/util.js',
  './js/tuner.js',
  './js/metronome.js',
  './js/drums.js',
  './js/chords.js',
  './js/chordlib.js',
  './js/dictionary.js',
  './js/scales.js',
  './js/looper.js',
  './js/rec-worklet.js',
  './js/ear.js',
  './js/slowdown.js',
  './js/stretch-worker.js',
  './js/diary.js',
  './js/db.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' scavalca la cache HTTP del browser, così si scaricano davvero i file nuovi
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('guitarlab-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first per i file dell'app, con aggiornamento in background
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
