import { test } from 'node:test'
import assert from 'node:assert/strict'
import { passouTempo, reconheceu } from '../app/tranca.js'
test('pede de novo só depois de um minuto fora do app', () => {
  assert.equal(passouTempo(0, 100000), true) // nunca liberou
  assert.equal(passouTempo(1000, 3600999), false)
  assert.equal(passouTempo(1000, 3601000), true)
  assert.equal(passouTempo(5000, 1000), true) // relógio do celular atrasado de propósito
})
test('só abre quando o aparelho reconheceu a pessoa', () => {
  const dados = sinais => { const d = new Uint8Array(37); d[32] = sinais; return d.buffer }
  assert.equal(reconheceu(dados(0b101)), true)
  assert.equal(reconheceu(dados(0b001)), false)
})
