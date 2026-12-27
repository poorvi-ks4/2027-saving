// Lets the installed app open offline. It stores app files only; savings records stay in local storage.
const CACHE = '365-savings-shell'
// Some hosts send `Vary: Origin`, which would stop the page's own requests matching the saved files.
const MATCH = { ignoreVary: true }

/** Saves a page with the files it needs. The page goes in last, so a cached page always has its files. */
async function saveShell(response) {
  const html = await response.clone().text()
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1])
  const cache = await caches.open(CACHE)
  const missing = []
  for (const f of files) if (!(await cache.match(f, MATCH))) missing.push(f)
  await cache.addAll(missing)
  await cache.put('/', response)
  const keep = new Set(['/', ...files])
  for (const request of await cache.keys())
    if (!keep.has(new URL(request.url).pathname)) await cache.delete(request, MATCH)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/', { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error('App page unavailable')
      return saveShell(r)
    }),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  if (request.mode === 'navigate') {
    // Online: always the latest version. Offline: the saved one.
    event.respondWith(
      fetch(request)
        .then((r) => {
          if (r.ok) event.waitUntil(saveShell(r.clone()).catch(() => {}))
          return r
        })
        .catch(async () => (await caches.match('/', MATCH)) ?? Response.error()),
    )
    return
  }
  event.respondWith(caches.match(request, MATCH).then((hit) => hit ?? fetch(request)))
})
