import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, hkdfSync, createDecipheriv, createPublicKey, verify, randomBytes } from 'node:crypto'
import { novaChave, publica, pedido } from '../supabase/functions/banco/aviso.js'

test('aviso: o aparelho consegue abrir, e a assinatura confere', async () => {
  const k = await novaChave(), ec = createECDH('prime256v1'), auth = randomBytes(16)
  ec.generateKeys()
  const p = await pedido(k, { endpoint: 'https://web.push.apple.com/abc', p256dh: ec.getPublicKey('base64url'), auth: auth.toString('base64url') }, { title: 'Olá', body: 'Feira: − R$ 10' }, 'https://exemplo.com')
  // Abre como o celular abriria.
  const b = Buffer.from(p.body), salt = b.subarray(0, 16), dela = b.subarray(21, 21 + b[20]), corpo = b.subarray(21 + b[20]), h = (chave, sal, info, n) => Buffer.from(hkdfSync('sha256', chave, sal, info, n))
  const base = h(ec.computeSecret(dela), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ec.getPublicKey(), dela]), 32)
  const d = createDecipheriv('aes-128-gcm', h(base, salt, 'Content-Encoding: aes128gcm\0', 16), h(base, salt, 'Content-Encoding: nonce\0', 12))
  d.setAuthTag(corpo.subarray(-16))
  const claro = Buffer.concat([d.update(corpo.subarray(0, -16)), d.final()])
  assert.equal(claro.at(-1), 2)
  assert.deepEqual(JSON.parse(claro.subarray(0, -1)), { title: 'Olá', body: 'Feira: − R$ 10' })
  const [, t, chave] = p.headers.Authorization.match(/^vapid t=(.+), k=(.+)$/), [a, c, s] = t.split('.')
  assert.equal(chave, publica(k))
  assert.equal(Buffer.from(chave, 'base64url').length, 65)
  assert.ok(verify('sha256', Buffer.from(`${a}.${c}`), { key: createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x, y: k.y }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')))
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://web.push.apple.com')
})
