// Speichert die App auf dem Geraet, damit sie ohne Internet startet.
// WICHTIG: Bei jeder Aenderung an der App die Nummer erhoehen, sonst sehen Nutzer die alte Fassung.
const VERSION = 'darts-11';
const TON = 'darts-ton-1'; // Ansagen, gefuellt von app.js. Nummer nur aendern (auch dort), wenn sich die Aufnahmen aendern.
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/engine.js', 'js/store.js', 'js/board.js', 'js/camera.js', 'js/detect.js', 'js/watch.js', 'js/fx.js', 'js/sync.js',
  'img/board-photo.jpg', 'img/board-blur.jpg', 'img/board-front.jpg', 'img/icon-180.png', 'img/icon-192.png', 'img/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('darts-') && n !== VERSION && n !== TON).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const find = name => caches.open(name).then(c => c.match(e.request, { ignoreSearch: true }));
  e.respondWith(find(VERSION).then(hit => hit || find(TON)).then(hit => hit || fetch(e.request)));
});
