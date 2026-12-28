import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, criarBanco } from './banco.mjs'
import { concluida, comodos, partes, diasAte } from '../app/datas.js'
const M = (room, x = {}) => ({ room, year: 2027, done: false, target_value: null, current_value: 0, ...x })
let como
after(() => como.fechar())
before(async () => {
  como = await criarBanco()
  await como(A, `select create_household('F','A')`)
  const [{ invite_code }] = await como(A, 'select invite_code from households')
  await como(B, `select join_household($1,'B')`, [invite_code])
})
test('rotina termina quando chega ao número, sem marcar nada', () => {
  assert.equal(concluida(M('Sala', { target_value: 5, current_value: 4 })), false)
  assert.equal(concluida(M('Sala', { target_value: '5', current_value: '5' })), true)
  assert.equal(concluida(M('Sala', { done: true })), true)
})
test('junta por cômodo e tira só o que foi feito em anos anteriores', () => {
  const r = comodos([M('Sala'), M('Cozinha', { done: true }), M('Sala', { done: true }), M(''), M('Quarto', { year: 2026, done: true }), M('Lavanderia', { year: 2026 })], 2027)
  assert.deepEqual(r.map(c => [c.nome, c.itens.length, c.feitas]), [['Sala', 2, 1], ['Cozinha', 1, 1], ['Lavanderia', 1, 0]])
})
test('separa o detalhe do título e conta os dias', () => {
  assert.deepEqual(partes('Trocar as toalhas (2x na semana)'), ['Trocar as toalhas', '2x na semana'])
  assert.deepEqual(partes('Faxina'), ['Faxina', ''])
  assert.equal(diasAte('2027-02-01', '2026-12-28'), 35)
})
test('os dois atualizam as metas da casa; as antigas ficam sem cômodo', async () => {
  await como(A, `insert into goals(title,area,horizon,year,room,kind,due,target_value) values('Lixo','familia','ano',2027,'Cozinha','limpeza','2027-02-01',18)`)
  await como(A, `insert into goals(title,area,horizon,year) values('Viagem','casal','ano',2027)`)
  assert.equal((await como(B, `update goals set current_value=1 where room='Cozinha' returning id`)).length, 1)
  assert.equal((await como(B, `select room from goals where title='Viagem'`))[0].room, '')
  await assert.rejects(como(A, `insert into goals(title,area,horizon,year,kind) values('x','familia','ano',2027,'outro')`), /check/)
})
