/* Daytripping — offline support.

   The book itself (pages, scripts, pictures) is kept on the device so it opens without a connection.
   Files are fetched fresh when there is a network and fall back to the saved copy when there is not,
   so an update is never hidden behind an old copy.

   Map pictures you have already looked at are kept too, so the route still draws on the road. Only
   tiles you actually viewed are kept (never downloaded in bulk), and never more than TILE_LIMIT.
   Route, search and nearby-place requests are never stored. */
'use strict';
const VERSION = 'dt-shell-v4';
const TILES = 'dt-tiles-v1';
const TILE_LIMIT = 500;
const SHELL = ['./', 'index.html', 'style.css', 'paper.js', 'geo.js', 'map.js', 'booklet.js', 'album-layout.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'assets/journey.webp', 'assets/kitchen.webp', 'assets/stickers.webp', 'assets/stickers2/01-steve-coffee.webp', 'assets/stickers2/02-roni-map.webp', 'assets/stickers2/03-ruth-puddle.webp', 'assets/stickers2/04-family-umbrella.webp', 'assets/stickers2/05-steve-ruth-pancakes.webp', 'assets/stickers2/06-roni-ruth-story.webp', 'assets/stickers2/07-weekend-suitcase.webp', 'assets/stickers2/08-cocoa-for-three.webp', 'assets/stickers2/09-mushroom-pasta.webp', 'assets/stickers2/10-rain-boots.webp', 'assets/stickers2/11-mountain-matchbox.webp', 'assets/stickers2/12-little-art-kit.webp', 'assets/paper-grain.png', 'assets/noto-hebrew.woff', 'assets/noto-serif-hebrew.woff'];
const isTile = url => /\/\d{1,2}\/\d+\/\d+\.(png|jpe?g|webp)(\?|$)/.test(url.pathname);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => Promise.all(SHELL.map(path => cache.add(path).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trimTiles() {
  const cache = await caches.open(TILES), keys = await cache.keys();
  for (let i = 0; i < keys.length - TILE_LIMIT; i++) await cache.delete(keys[i]);   // oldest first
}
async function tile(request) {
  const cache = await caches.open(TILES), hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response.ok) { await cache.put(request, response.clone()); trimTiles(); }
    return response;
  } catch (error) { return Response.error(); }
}
async function fresh(request) {
  const cache = await caches.open(VERSION);
  try {
    const response = await Promise.race([fetch(request), new Promise((_, reject) => setTimeout(reject, 6000))]);
    if (response && response.status === 200 && new URL(request.url).origin === location.origin) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (error) {
    const hit = await cache.match(request, {ignoreSearch: true}) || (request.mode === 'navigate' ? await cache.match('index.html') : null);
    return hit || Response.error();
  }
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (isTile(url)) { event.respondWith(tile(request)); return; }
  if (url.origin === location.origin) event.respondWith(fresh(request));
});
