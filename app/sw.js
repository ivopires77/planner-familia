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
self.addEventListener('push', e => {
  let a = {}
  try { a = e.data.json() } catch { /* aviso sem texto */ }
  e.waitUntil(self.registration.showNotification(a.title || 'Finanças', { body: a.body || 'Há movimentação nova no banco.', icon: a.icon || 'financas/icone-192.png', data: a.url || 'financas/' }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = new URL(e.notification.data || 'financas/', self.registration.scope).href, financas = u => u.includes('/financas/')
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => { const c = l.find(c => c.url.startsWith(url) && financas(c.url) === financas(url)); return c ? c.focus() : self.clients.openWindow(url) }))
})
