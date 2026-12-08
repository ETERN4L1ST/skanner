// Service worker: gjør at appen starter og virker uten nett. Viser lagret versjon med en gang og henter oppdatering i bakgrunnen.
const VERSION = 'v3';
const CACHE = 'lommeskanner-' + VERSION;
const SHELL = ['./', './index.html', './app.css', './app.js', './img.js', './pdf.js', './ocr.js', './db.js', './sample.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];
const DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname); // lokalt: alltid nyeste filer først
const EXTERNAL =['https://fonts.googleapis.com', 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('lommeskanner-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url), same = url.origin === self.location.origin;
  if (!same && !EXTERNAL.some(o => req.url.startsWith(o))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = same && req.mode === 'navigate' ? './index.html' : req;
    const hit = await cache.match(key, { ignoreSearch: same });
    const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) cache.put(key, r.clone()); return r; }).catch(() => null);
    if (DEV) return (await net) || hit || new Response('Frakoblet', { status: 503 });
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || new Response('Frakoblet', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
