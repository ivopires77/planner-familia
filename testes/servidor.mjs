import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
const raiz = resolve(import.meta.dirname, '../app'), tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
http.createServer(async (q, r) => {
  try {
    const p = new URL(q.url, 'http://x').pathname, f = resolve(raiz, '.' + decodeURIComponent(p.endsWith('/') ? p + 'index.html' : p))
    if (!f.startsWith(raiz + sep)) throw 0
    // Aqui o app sempre abre como demonstração, longe dos dados reais.
    const b = p === '/config.js' ? "export const SUPABASE_URL = '', SUPABASE_KEY = ''" : await readFile(f); r.writeHead(200, { 'Content-Type': tipos[extname(f)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b)
  } catch { r.writeHead(404); r.end() }
}).listen(4173, '127.0.0.1')
