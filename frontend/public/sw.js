/*
 * MovieTracker service worker.
 *
 * Static shell only — the API (Supabase Edge Functions), fonts and Telegram
 * are cross-origin and always go straight to the network, so alert data is
 * never served from a stale cache.
 *
 *  - navigations  → revalidate the page with the server,
 *                   falls back to the cached shell when offline
 *  - /assets/*    → cache first (filenames are content-hashed by Vite),
 *                   refreshed in the background
 *  - everything else same-origin → stale-while-revalidate
 */
const VERSION = 'movietracker-v2';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('movietracker-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const cacheFirst = (request) =>
  caches.match(request).then((hit) => {
    const refresh = fetch(request)
      .then((response) => {
        if (response && response.ok) {
          caches.open(VERSION).then((cache) => cache.put(request, response.clone()));
        }
        return response;
      })
      .catch(() => hit);
    return hit || refresh;
  });

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // API / fonts / Telegram

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok) {
            caches.open(VERSION).then((cache) => cache.put('/index.html', response.clone()));
          }
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(cacheFirst(request));
});
