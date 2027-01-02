import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evento, interessa, planejar, executar, idEvento } from '../supabase/functions/agenda/nucleo.js'
import { idade, domingo, somar, progresso, periodo, mover } from '../app/datas.js'
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e', Z = 'America/Sao_Paulo'
const T = x => ({ id: ID, title: 'x', date: '2027-01-31', owner_id: 'a', assignee_id: null, start_time: null, end_time: null, remind_min: null, private: false, done: false, notes: '', ...x })
test('privado nunca vai para a agenda do outro', () => {
  assert.equal(interessa(T({ private: true, assignee_id: 'a' }), 'b'), false)
  assert.equal(interessa(T({ private: true, assignee_id: 'a' }), 'a'), true)
  assert.equal(interessa(T(), 'b'), true)
  assert.equal(interessa(T({ assignee_id: 'a' }), 'b'), false)
})
test('monta horários, dia todo e avisos', () => {
  assert.match(idEvento(ID), /^[a-v0-9]{34}$/)
  assert.deepEqual(evento(T(), Z).end, { date: '2027-02-01' })
  assert.equal(evento(T({ remind_min: 60 }), Z).reminders.overrides[0].minutes, 240)
  assert.equal(evento(T({ start_time: '09:30:00' }), Z).end.dateTime, '2027-01-31T10:30:00')
  assert.equal(evento(T({ start_time: '23:30:00' }), Z).end.dateTime, '2027-01-31T23:59:00')
  assert.equal(evento(T({ start_time: '09:30', remind_min: 0 }), Z).reminders.overrides[0].minutes, 0)
})
test('cria, não repete, atualiza e apaga', async () => {
  const v = new Map(), pedidos = []
  const rodar = ts => executar(planejar(ts, [...v].map(([task_id, hash]) => ({ task_id, hash })), 'a', Z),
    async (m, c) => { pedidos.push(m + c); return { ok: true, status: 200 } }, async (t, h) => v.set(t.id, h), async x => v.delete(x.task_id))
  await rodar([T()]); await rodar([T()]); await rodar([T({ title: 'y' })]); await rodar([])
  assert.deepEqual(pedidos, ['POST', `PUT/${idEvento(ID)}`, `DELETE/${idEvento(ID)}`])
})
test('evento que já existia é reaproveitado (409)', async () => {
  const p = []
  await executar(planejar([T()], [], 'a', Z), async m => { p.push(m); return m === 'POST' ? { ok: false, status: 409 } : { ok: true, status: 200 } }, async () => {}, async () => {})
  assert.deepEqual(p, ['POST', 'PUT'])
})
test('datas e progresso', () => {
  assert.equal(domingo('2027-01-02'), '2026-12-27'); assert.equal(domingo('2026-12-27'), '2026-12-27'); assert.equal(somar('2026-12-31', 1), '2027-01-01')
  assert.equal(idade('2023-03-10', '2026-12-27'), '3 anos e 9 meses'); assert.equal(idade('2026-03-10', '2026-12-27'), '9 meses')
  assert.equal(progresso({ id: 1, target_value: 200, current_value: 50 }, []), 25)
  assert.equal(progresso({ id: 1 }, [{ goal_id: 1, done: true }, { goal_id: 1, done: false }]), 50)
})
test('visões de dia, semana e mês', () => {
  assert.deepEqual(periodo('dia', '2026-12-27').dias, ['2026-12-27'])
  const s = periodo('semana', '2026-12-27'); assert.deepEqual([s.de, s.ate, s.dias.length], ['2026-12-27', '2027-01-02', 7])
  const m = periodo('mes', '2026-12-27'); assert.deepEqual([m.de, m.ate, m.dias[0], m.dias.at(-1), m.dias.length], ['2026-12-01', '2026-12-31', '2026-11-29', '2027-01-02', 35])
  assert.equal(periodo('mes', '2026-02-10').dias.length, 28)
  assert.equal(mover('mes', '2027-01-31', 1), '2027-02-28'); assert.equal(mover('mes', '2027-01-15', -1), '2026-12-15')
  assert.equal(mover('dia', '2026-12-31', 1), '2027-01-01'); assert.equal(mover('semana', '2026-12-27', -1), '2026-12-20')
})
