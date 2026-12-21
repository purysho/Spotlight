/* Spotlight service worker. Versioned cache; same-origin app shell only. */
const VERSION = 'spotlight-v1.0.0';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];

function scoped(path) {
  return new URL(path, self.registration.scope).href;
}

async function precache() {
  const cache = await caches.open(VERSION);
  await Promise.all(CORE.map(async (path) => {
    try { await cache.add(new Request(scoped(path), { cache: 'reload' })); } catch { /* optional asset */ }
  }));
  // Read the built index to discover hashed JS/CSS so the first offline reload works.
  try {
    const indexUrl = scoped('index.html');
    const response = await fetch(new Request(indexUrl, { cache: 'reload' }));
    if (response.ok) {
      await cache.put(indexUrl, response.clone());
      const html = await response.text();
      const refs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g)).map((m) => m[1]);
      const assets = refs.filter((ref) => /(?:^|\/)assets\//.test(ref) || /manifest\.webmanifest$|icons\//.test(ref));
      await Promise.all(assets.map(async (ref) => {
        try { await cache.add(new Request(new URL(ref, indexUrl).href, { cache: 'reload' })); } catch { /* ignore */ }
      }));
    }
  } catch { /* offline install falls back to runtime caching */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(scoped('index.html'), fresh.clone());
        return fresh;
      } catch {
        return (await cache.match(scoped('index.html'))) || (await cache.match(scoped('./'))) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(request, { ignoreSearch: false });
    if (cached) return cached;
    try {
      const fresh = await fetch(request);
      if (fresh.ok && fresh.type === 'basic') await cache.put(request, fresh.clone());
      return fresh;
    } catch {
      return cached || Response.error();
    }
  })());
});
