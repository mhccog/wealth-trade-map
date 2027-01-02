/* Wealth Trade Map service worker: caches the page so it opens offline (e.g. on a phone with no signal).
   - App files (same origin): network first, falling back to the cache. Online you always get the newest version.
   - Map tiles/styles (OpenFreeMap) and postcode lookups: cache first after the first load, so visited map areas work offline.
   - The sync Worker (workers.dev) is never cached: the saved data there is the source of truth.
   Bump VERSION whenever the app files change. */
const VERSION = 'wtm-v15-hide-field-notes-playbook';
const SHELL = VERSION + '-shell';
const RUNTIME = VERSION + '-runtime';
const AUDIO = 'wtm-audio-v1';   // recorded voices: filled only when a section is played (and the next one), never precached; survives version bumps
const FILES = ['./', './index.html', './app.js', './learn.js', './listen.js', './discover.js', './visuals.js', './visuals.css', './playbook.json', './style.css', './data.json', './data.original.json', './learning.json', './industries.json', './manifest.webmanifest', './cabinet.css', './visuals/photos.json', './visuals/atlas-hero.webp', './visuals/cat/rare-sm.webp', './visuals/cat/bespoke-sm.webp', './visuals/cat/property-sm.webp', './visuals/cat/toys-sm.webp', './visuals/cat/time-sm.webp', './visuals/cat/access-sm.webp', './visuals/cat/wealth-sm.webp', './visuals/cat/health-sm.webp', './visuals/cat/kids-sm.webp', './visuals/cat/travel-sm.webp', './visuals/cat/makers-sm.webp', './visuals/cat/hidden-sm.webp', './visuals/cat/hands-sm.webp', './visuals/cat/screen-sm.webp', './visuals/cat/antiques-sm.webp', './fonts/fonts.css', './fonts/fraunces-normal-latin.woff2', './fonts/karla-normal-latin.woff2', './vendor/maplibre-gl.js', './vendor/maplibre-gl.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('wtm-') && !k.startsWith(VERSION) && !k.startsWith('wtm-audio')).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/workers\.dev$/.test(url.hostname)) return;
  if (/\/(?:audio\/)?[a-z]{2}_[a-z]+\/[0-9a-f]+\.mp3$/.test(url.pathname)) { e.respondWith(audioResponse(req)); return; }   // recorded voices: here (audio/<voice>/<hash>.mp3) or on the primer audio host (<voice>/<hash>.mp3)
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

/* Recorded voices. Safari insists on real 206 answers to the audio element's Range requests, so we keep the whole file in the cache
   (put when first played) and answer ranges ourselves. Offline, anything already played still plays. */
async function audioResponse(req) {
  const cache = await caches.open(AUDIO);
  let res = await cache.match(req.url);
  if (!res) {
    const net = await fetch(req.url).catch(() => null);
    if (!net || !net.ok) return net || Response.error();
    await cache.put(req.url, net.clone());
    res = net;
  }
  const range = req.headers.get('range');
  const buf = await res.arrayBuffer();
  const type = 'audio/mpeg';
  if (!range) return new Response(buf, { status: 200, headers: { 'Content-Type': type, 'Content-Length': buf.byteLength, 'Accept-Ranges': 'bytes' } });
  const m = /bytes=(\d*)-(\d*)/.exec(range); const size = buf.byteLength;
  let start = m && m[1] !== '' ? +m[1] : 0, end = m && m[2] !== '' ? +m[2] : size - 1;
  if (m && m[1] === '' && m[2] !== '') { start = Math.max(0, size - +m[2]); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' } });
}
