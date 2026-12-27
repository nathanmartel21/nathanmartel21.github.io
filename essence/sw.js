/* Meilleur plein — service worker minimal.
   Réseau d'abord pour les fichiers de l'app (une mise à jour arrive tout de suite),
   cache en secours hors ligne. La bibliothèque de carte, figée, est servie du cache.
   Les prix, adresses et tuiles (autres domaines) ne sont jamais mis en cache ici. */

const CACHE = 'essence-v2';
const ASSETS = [
  './', './style.css', './app.js', './data.js', './map.js', './manifest.webmanifest',
  './icon.svg', './icon-192.png', './icon-512.png', './icon-180.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.allSettled(ASSETS.map((u) => c.add(new Request(u, { cache: 'reload' })))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // Ne supprimer que nos anciennes versions : les autres apps du site partagent ce stockage.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('essence-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const frozen = request.url.includes('/vendor/');
    if (frozen) { const hit = await cache.match(request); if (hit) return hit; }
    try {
      const res = await fetch(request);
      if (res.ok) e.waitUntil(cache.put(request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(request) || (request.mode === 'navigate' && await cache.match('./'));
      if (hit) return hit;
      throw err;
    }
  })());
});
