const cacheName = 'itsnion-offline-v1'
const fallback = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.add(
          new Request(fallback, { credentials: 'omit', redirect: 'error' }),
        ),
      ),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (
    request.method !== 'GET' ||
    request.mode !== 'navigate' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/admin')
  )
    return
  event.respondWith(
    fetch(request).catch(() => caches.match(fallback, { cacheName })),
  )
})
