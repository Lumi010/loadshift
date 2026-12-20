/* Filled at build time from the exact static assets. */
const namespace = `loadshift:${self.registration.scope}|`
const cacheName = `${namespace}__BUILD_ID__`
const assets = __ASSET_URLS__
const cacheable = new Set(assets.map(asset => new URL(asset, self.registration.scope).href))
const home = new URL('./', self.registration.scope).href

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(namespace) && name !== cacheName)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const address = `${url.origin}${url.pathname}`
  const isHome = request.mode === 'navigate' && address === home
  if (!isHome && !cacheable.has(address)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const cached = await cache.match(isHome ? home : address)
    return cached ?? fetch(request)
  })())
})
