// Rede primeiro; a cópia guardada só abre a tela quando não há internet. Dados nunca são guardados.
const CACHE = 'planner-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.search) return
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(k => k.put(e.request, c))) }
    return r
  }).catch(() => caches.match(e.request).then(r => r || Response.error())))
})
