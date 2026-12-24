const cacheName = 'auren-shell-BUILD_ID'
// Cloudflare redirects /index.html to /. Cache the canonical response so
// standalone navigation can be served with redirect mode set to manual.
const files = ASSET_LIST.map((path) => (path === '/index.html' ? '/' : path))
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(files.map((path) => new Request(path, { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('auren-shell-') && key !== cacheName) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return
  const path = url.pathname === '/index.html' ? '/' : url.pathname
  if (files.includes(path))
    event.respondWith(
      caches.open(cacheName).then(async (cache) => (await cache.match(path)) || fetch(event.request)),
    )
})
