// Guarda la caja en el portátil para que abra sin internet.
const VERSION = 'caja-v12';
const BASE = ['./', 'index.html', 'caja.css?v=12', 'app.js?v=12', 'vendor/supabase.js', 'manifest.webmanifest', 'icono.svg',
  '../js/config.js?v=10', '../js/colores.js?v=10', '../data/catalogo.json?v=10'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('caja-') && k !== VERSION && k !== 'caja-fotos').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  // Fotos (de la web o de Supabase): se guardan la primera vez que se ven.
  if (/\/img\/|\/storage\/v1\/object\/public\//.test(url.pathname)) {
    e.respondWith(caches.open('caja-fotos').then(async (c) => (await c.match(req))
      || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return; // la API de Supabase va siempre por internet
  // Archivos de la caja: con internet, la versión nueva; sin internet, la guardada.
  e.respondWith(fetch(req, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(req, copia)); }
    return r;
  }).catch(() => caches.match(req).then((r) => r || caches.match('./'))));
});
