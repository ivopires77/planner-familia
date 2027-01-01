import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { criarBanco, A, B } from './banco.mjs'
import { repeticoes, ateSugerido } from '../app/datas.js'
let como
const tarefa = (quem, title, date, x = {}) => como(quem, `insert into tasks (title, date, start_time, remind_min, assignee_id, private) values ($1,$2,$3,$4,$5,$6) returning id`,
  [title, date, x.hora ?? null, x.min === undefined ? 30 : x.min, x.de ?? null, !!x.privado]).then(r => r[0].id)
const pegar = async quando => (await como.servidor('select * from claim_reminders($1)', [quando])).map(r => [r.user_id === A ? 'A' : 'B', r.title, r.body]).sort((x, y) => String(x).localeCompare(String(y)))
before(async () => {
  como = await criarBanco()
  await como(A, `select create_household('F','Ana')`)
  const [{ invite_code }] = await como.servidor('select invite_code from households')
  await como(B, `select join_household($1,'Beto')`, [invite_code])
  for (const [u, n] of [[A, 'a'], [B, 'b']]) await como.servidor(`insert into planner_subs values ($1,$2,'k','a')`, ['https://web.push.apple.com/' + n, u])
})
after(() => como.fechar())

test('repetições: dia, semana e mês, sem perder o dia 31', () => {
  assert.equal(repeticoes('2027-01-01', 'dia', '2027-01-10').length, 10)
  assert.deepEqual(repeticoes('2027-01-01', 'semana', '2027-01-20'), ['2027-01-01', '2027-01-08', '2027-01-15'])
  assert.deepEqual(repeticoes('2027-01-31', 'mes', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  assert.deepEqual(repeticoes('2027-01-07', 'quinzena', '2027-02-10'), ['2027-01-07', '2027-01-21', '2027-02-04'])
  assert.deepEqual(repeticoes('2027-01-01', '', undefined), ['2027-01-01'])
  assert.equal(ateSugerido('2027-01-01', 'dia'), '2027-04-01')
})
test('avisa antes, uma vez só, e cada um recebe o que é seu', async () => {
  await tarefa(A, 'Dentista', '2028-03-10', { hora: '14:30' })
  await tarefa(A, 'Segredo', '2028-03-10', { hora: '14:30', de: A, privado: true })
  await tarefa(A, 'Sem aviso', '2028-03-10', { hora: '14:30', min: null })
  await tarefa(B, 'Lavar o banheiro', '2028-03-11', { de: B })
  assert.deepEqual(await pegar('2028-03-10T13:55:00-03:00'), [])
  assert.deepEqual(await pegar('2028-03-10T14:00:02-03:00'), [['A', 'Dentista', 'Hoje às 14:30'], ['A', 'Segredo', 'Hoje às 14:30'], ['B', 'Dentista', 'Hoje às 14:30']])
  assert.deepEqual(await pegar('2028-03-10T14:05:00-03:00'), [])
  assert.deepEqual(await pegar('2028-03-10T20:00:00-03:00'), [['B', 'Lavar o banheiro', 'Amanhã']])
})
test('as atividades sem horário do dia seguinte chegam em um aviso só', async () => {
  for (const t of ['Quarto', 'Banheiro', 'Marmita', 'Sala']) await tarefa(A, t, '2028-04-02', { de: A })
  await tarefa(A, 'Médico', '2028-04-02', { hora: '20:30', min: 1440, de: A })
  assert.deepEqual(await pegar('2028-04-01T20:00:00-03:00'), [['A', 'Amanhã: 4 atividades', 'Quarto, Banheiro, Marmita e mais 1']])
  assert.deepEqual(await pegar('2028-04-01T20:05:00-03:00'), [])
  assert.deepEqual(await pegar('2028-04-01T20:30:00-03:00'), [['A', 'Médico', 'Amanhã às 20:30']])
})
test('às 21h, junta tarefas e metas do dia que ficaram sem fazer', async () => {
  const id = await tarefa(A, 'Feita', '2028-03-12', { min: null, de: B })
  await como(B, 'update tasks set done=true where id=$1', [id])
  assert.deepEqual(await pegar('2028-03-12T21:00:00-03:00'), [])
  for (const [t, h] of [['Mercado', '09:00'], ['Escola', '08:00'], ['Conta', '10:00'], ['Louça', null]]) await tarefa(A, t, '2028-03-13', { hora: h, min: null, de: B })
  const meta = (t, due, x) => como(A, `insert into goals (title, area, horizon, year, due, done, room) values ($1,$2,'semana',2028,$3,$4,$5)`, [t, x.area, due, !!x.feita, x.room ?? ''])
  await meta('Limpar o box', '2028-03-13', { area: 'familia', room: 'Banheiro' }); await meta('Correr', '2028-03-13', { area: 'pessoal', feita: true }); await meta('Ontem', '2028-03-12', { area: 'pessoal' })
  assert.deepEqual(await pegar('2028-03-13T21:03:00-03:00'), [
    ['A', 'Ficou 1 coisa sem fazer hoje', 'Banheiro: Limpar o box. Toque para marcar ou mudar o dia.'],
    ['B', 'Ficaram 5 coisas sem fazer hoje', 'Escola, Mercado, Conta e mais 2. Toque para marcar ou mudar o dia.']])
  assert.deepEqual(await pegar('2028-03-13T21:06:00-03:00'), [])
})
test('sem aparelho ligado não há lembrete; aparelhos e lembretes são só do servidor', async () => {
  for (const q of ['select * from planner_subs', 'select * from reminder_log', 'select * from due_reminders()', 'select * from claim_reminders()']) await assert.rejects(como(A, q), /permission denied/)
  await como.servidor('delete from planner_subs where user_id=$1', [A])
  await tarefa(A, 'Só A', '2028-03-20', { hora: '10:00', de: A })
  assert.deepEqual(await pegar('2028-03-20T09:30:00-03:00'), [])
})
