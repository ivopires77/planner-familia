import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resumir } from '../app/datas.js'
const T = (id, feita = false) => ({ id, tarefa: true, feita }), G = (id, passou = false) => ({ id, passou })
const ids = l => l.map(x => x.id)

test('resumo separa atrasadas, o que vem e o que já passou', () => {
  const r = resumir([{ d: '2026-12-28', itens: [T('a'), T('b', true), G('c', true)] }, { d: '2026-12-29', itens: [] }, { d: '2026-12-30', itens: [T('d'), T('e', true)] }, { d: '2026-12-31', itens: [] }, { d: '2027-01-01', itens: [G('f')] }], '2026-12-30')
  assert.deepEqual([r.total, r.falta], [6, 3])
  assert.deepEqual([ids(r.atrasadas), ids(r.passou)], [['a'], ['b', 'c']])
  assert.deepEqual(r.frente.map(x => x.d), ['2026-12-30', '2027-01-01'])
})
test('hoje aparece mesmo livre, e evento de vários dias conta uma vez', () => {
  assert.deepEqual(resumir([{ d: '2026-12-30', itens: [] }], '2026-12-30'), { total: 0, falta: 0, atrasadas: [], passou: [], frente: [{ d: '2026-12-30', itens: [] }] })
  const r = resumir([{ d: '2026-12-29', itens: [G('v')] }, { d: '2026-12-30', itens: [G('v')] }, { d: '2026-12-31', itens: [G('v')] }], '2026-12-30')
  assert.deepEqual([r.total, r.falta, r.passou.length], [1, 1, 1])
})
