// Aviso no celular pelo padrão Web Push: conteúdo cifrado para o aparelho (RFC 8291) e assinado pelo servidor (RFC 8292).
const txt = s => new TextEncoder().encode(s)
const ler = s => Uint8Array.from(atob(String(s).replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
const escrever = b => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const juntar = (...l) => { const r = new Uint8Array(l.reduce((n, b) => n + b.length, 0)); let i = 0; for (const b of l) { r.set(b, i); i += b.length } return r }
const P256 = { namedCurve: 'P-256' }
async function derivar(chave, salt, info, bytes) {
  const k = await crypto.subtle.importKey('raw', chave, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8))
}

export async function novaChave() {
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', ...P256 }, true, ['sign', 'verify']), { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', par.privateKey)
  return { kty, crv, x, y, d }
}
export const publica = k => escrever(juntar([4], ler(k.x), ler(k.y)))

export async function cifrar(texto, { p256dh, auth }) {
  const aparelho = ler(p256dh), par = await crypto.subtle.generateKey({ name: 'ECDH', ...P256 }, true, ['deriveBits']), minha = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey))
  const segredo = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', aparelho, { name: 'ECDH', ...P256 }, false, []) }, par.privateKey, 256))
  const base = await derivar(segredo, ler(auth), juntar(txt('WebPush: info\0'), aparelho, minha), 32), salt = crypto.getRandomValues(new Uint8Array(16))
  const chave = await crypto.subtle.importKey('raw', await derivar(base, salt, txt('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const corpo = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await derivar(base, salt, txt('Content-Encoding: nonce\0'), 12) }, chave, juntar(txt(texto), [2])))
  return juntar(salt, [0, 0, 16, 0], [minha.length], minha, corpo) // blocos de 4096 bytes
}
export async function pedido(k, aparelho, aviso, contato, agora = Date.now()) {
  const jwt = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(aparelho.endpoint).origin, exp: Math.floor(agora / 1000) + 12 * 3600, sub: contato }].map(o => escrever(txt(JSON.stringify(o)))).join('.')
  const chave = await crypto.subtle.importKey('jwk', k, { name: 'ECDSA', ...P256 }, false, ['sign']), assinatura = escrever(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chave, txt(jwt)))
  return { method: 'POST', body: await cifrar(JSON.stringify(aviso), aparelho), headers: { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', TTL: '43200', Urgency: 'normal', Authorization: `vapid t=${jwt}.${assinatura}, k=${publica(k)}` } }
}
