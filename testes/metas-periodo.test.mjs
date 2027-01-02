import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, criarBanco } from './banco.mjs'
import { adiar, doPeriodo, porComodo, prazoGeral } from '../app/datas.js'
const M = (horizon, due, x = {}) => ({ horizon, due, room: '', done: false, target_value: null, current_value: 0, ...x })
let como, fam
after(() => como.fechar())
before(async () => {
  como = await criarBanco()
  fam = (await como(A, `select create_household('F','A') id`))[0].id
  const [{ invite_code }] = await como(A, 'select invite_code from households')
  await como(B, `select join_household($1,'B')`, [invite_code])
})
const meta = async (u, title, x = {}) => (await como(u, `insert into goals(title,area,horizon,year,room,kind,target_value) values($1,'familia','ano',2027,$2,$3,$4) returning id`, [title, x.room ?? 'Sala', x.kind ?? 'comprar', x.alvo ?? null]))[0].id
const item = async g => (await como(A, `select i.*, l.name lista from list_items i join lists l on l.id=i.list_id where goal_id=$1`, [g]))[0]
const feita = async g => (await como(A, 'select done from goals where id=$1', [g]))[0].done
const finalizar = async (u, i, nome) => {
  const p = `${fam}/${u}/${nome}`; await como(u, `insert into storage.objects(bucket_id,name) values('notas',$1)`, [p])
  return (await como(u, `select finish_purchase($1,$2,'Loja','2027-01-05',10,$3) id`, [i.list_id, [i.id], p]))[0].id
}

test('períodos: a semana de hoje mostra também as atrasadas', () => {
  const l = [M('semana', '2027-01-02'), M('semana', '2026-12-20'), M('semana', '2026-12-20', { done: true }), M('mes', '2026-12-31'), M('semana', '2027-01-05')]
  const r = doPeriodo(l, 'semana', '2026-12-28', '2026-12-28')
  assert.deepEqual([r.de, r.ate, r.itens.length, r.atrasadas.length], ['2026-12-27', '2027-01-02', 1, 1])
  assert.equal(doPeriodo(l, 'semana', '2027-01-04', '2026-12-28').atrasadas.length, 0)
  assert.equal(doPeriodo(l, 'mes', '2026-12-28', '2026-12-28').itens.length, 1)
})
test('postergar conta do prazo, ou de hoje se ele já passou', () => {
  assert.equal(adiar('2027-02-01', 'semana', '2026-12-28'), '2027-02-08')
  assert.equal(adiar('2026-12-01', 'semana', '2026-12-28'), '2027-01-04')
  assert.equal(adiar('2027-01-31', 'mes', '2026-12-28'), '2027-02-28')
})
test('uma meta adiada não muda o prazo da casa', () => {
  assert.equal(prazoGeral([M('ano', '2027-02-01'), M('ano', '2027-02-01'), M('ano', '2027-03-01')]), '2027-02-01')
  assert.equal(prazoGeral([M('ano', null)]), null)
})
test('meta da semana ou do mês precisa de prazo', async () => {
  await assert.rejects(como(A, `insert into goals(title,area,horizon,year) values('x','familia','semana',2027)`), /check/)
  await como(A, `insert into goals(title,area,horizon,year,due) values('x','familia','mes',2027,'2027-01-31')`)
})
test('compra da casa entra na lista, uma vez só, e acompanha a meta', async () => {
  const g = await meta(A, 'Difusor'), h = await meta(B, 'Tapete')
  const i = await item(g)
  assert.deepEqual([i.title, i.room, i.lista], ['Difusor', 'Sala', 'Itens para casa'])
  assert.equal((await item(h)).list_id, i.list_id)
  await como(B, `update goals set title='Difusor elétrico', due='2027-02-08' where id=$1`, [g])
  assert.equal((await item(g)).title, 'Difusor elétrico')
  await como(A, `update goals set kind='limpeza' where id=$1`, [h]); assert.equal(await item(h), undefined)
  await como(A, `update goals set kind='comprar' where id=$1`, [h]); assert.ok(await item(h))
  const id = (await item(h)).id
  await como(B, 'delete from goals where id=$1', [h])
  assert.equal((await como(A, 'select * from list_items where id=$1', [id])).length, 0)
  for (const x of [{ kind: 'limpeza' }, { room: '' }, { alvo: 3 }]) assert.equal(await item(await meta(A, 'x', x)), undefined)
})
test('finalizar com a nota conclui a meta; apagar a compra reabre', async () => {
  const g = await meta(A, 'Cestinha'), i = await item(g)
  await assert.rejects(como(A, `select finish_purchase($1,$2,'Loja','2027-01-05',10,null)`, [i.list_id, [i.id]]), /nota fiscal/)
  assert.equal(await feita(g), false)
  const c = await finalizar(B, i, 'c.jpg')
  assert.equal(await feita(g), true)
  await como(A, 'delete from purchases where id=$1', [c])
  assert.equal(await feita(g), false)
  await finalizar(A, i, 'c2.jpg')
  await como(A, 'delete from goals where id=$1', [g])
  assert.equal((await como(A, 'select goal_id from list_items where id=$1', [i.id]))[0].goal_id, null)
})
test('ninguém liga um item a uma meta por conta própria', async () => {
  const i = await item(await meta(A, 'Bandeja'))
  await assert.rejects(como(A, `update list_items set goal_id=null where id=$1`, [i.id]), /permission denied/)
  await assert.rejects(como(A, `update lists set home=false`), /permission denied/)
})
test('os dois põem itens na lista da casa, cada um no seu cômodo', async () => {
  const { list_id } = await item(await meta(A, 'Vaso'))
  await como(B, `insert into list_items(list_id,title,room) values($1,'Panela','Cozinha')`, [list_id])
  await como(A, `update list_items set room='Copa' where title='Panela'`)
  assert.equal((await como(B, `select room from list_items where title='Panela'`))[0].room, 'Copa')
  const g = await meta(B, 'Espelho'); await como(A, `update goals set room='Quarto 2' where id=$1`, [g])
  assert.equal((await item(g)).room, 'Quarto 2')
  assert.deepEqual(porComodo([{ room: '' }, { room: 'Sala' }, { room: 'Cozinha' }, { room: 'Sala' }]).map(([n, l]) => [n, l.length]), [['Cozinha', 1], ['Sala', 2], ['', 1]])
})
