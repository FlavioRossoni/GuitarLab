// Service worker: rende l'app utilizzabile offline.
// Quando pubblichi una nuova versione, aumenta il numero in VERSION (es. guitarlab-v2 → guitarlab-v3):
// i telefoni mostreranno l'avviso "Nuova versione disponibile" e il numero comparirà nelle Impostazioni.
const VERSION = 'guitarlab-v2';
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
  './js/update.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' scavalca la cache HTTP del browser, così si scaricano davvero i file nuovi
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
  // La nuova versione resta in attesa finché l'utente non tocca "Aggiorna" (o chiude e riapre l'app)
});

self.addEventListener('message', (e) => {
  const msg = e.data || {};
  if (msg.type === 'SKIP_WAITING') self.skipWaiting();
  else if (msg.type === 'GET_VERSION' && e.ports[0]) e.ports[0].postMessage(VERSION);
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // cancella solo le proprie cache: altre app (es. BassLab) possono stare sullo stesso dominio
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('guitarlab-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first: i file dell'app cambiano solo quando si installa una nuova versione,
// così sul telefono c'è sempre una versione completa e coerente
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then((cache) => cache.match(req, { ignoreSearch: true }).then((cached) =>
      cached || fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      })))
  );
});
