/* Wealth Trade Map service worker: caches the page so it opens offline (e.g. on a phone with no signal).
   - App files (same origin): network first, falling back to the cache. Online you always get the newest version.
   - Map tiles/styles (OpenFreeMap) and postcode lookups: cache first after the first load, so visited map areas work offline.
   - The sync Worker (workers.dev) is never cached: the saved data there is the source of truth.
   Bump VERSION whenever the app files change. */
const VERSION = 'wtm-v3-research';
const SHELL = VERSION + '-shell';
const RUNTIME = VERSION + '-runtime';
const FILES = ['./', './index.html', './app.js', './learn.js', './listen.js', './style.css', './data.json', './data.original.json', './learning.json', './manifest.webmanifest', './vendor/maplibre-gl.js', './vendor/maplibre-gl.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('wtm-') && !k.startsWith(VERSION)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/workers\.dev$/.test(url.hostname)) return;
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('./index.html') : null);
        return hit || Response.error();
      }
    })());
    return;
  }
  if (/(^|\.)openfreemap\.org$/.test(url.hostname) || url.hostname === 'api.postcodes.io') {
    e.respondWith((async () => {
      const cache = await caches.open(RUNTIME);
      const hit = await cache.match(req);
      const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
});
