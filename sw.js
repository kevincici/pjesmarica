/* Pjesmarica service worker: aplikacija radi i bez interneta (na nastupu!). */
importScripts('version.js');
const VERZIJA = 'pjesmarica-' + self.PJESMARICA_VERZIJA;
const DATOTEKE = ['./', 'index.html', 'styles.css', 'version.js', 'akordi.js', 'baza.js', 'izvoz.js', 'uvoz.js', 'app.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
// Popis pjesama postoji samo na PC-u (javna verzija je prazna, pjesme dolaze iz paketa .zip) – zato nije obavezan.
const NEOBAVEZNO = ['data/pjesme.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERZIJA).then((c) => c.addAll(DATOTEKE.map((f) => new Request(f, { cache: 'reload' })))
    .then(() => Promise.all(NEOBAVEZNO.map((f) => fetch(f, { cache: 'reload' }).then((r) => (r.ok ? c.put(f, r) : null)).catch(() => null))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== VERZIJA && x !== 'pjesmarica-fontovi').map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
// Datoteke aplikacije: prvo mreža (uvijek nova verzija), bez mreže iz spremnika.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { // font Manrope i bez interneta
    e.respondWith(caches.open('pjesmarica-fontovi').then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }))));
    return;
  }
  if (url.origin !== self.location.origin) return;
  const spremi = (r) => { if (r.ok) { const k = r.clone(); caches.open(VERZIJA).then((c) => c.put(e.request, k)); } return r; };
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(spremi).catch(() => caches.match(e.request, { ignoreSearch: true }).then((h) => h || Response.error())));
});
