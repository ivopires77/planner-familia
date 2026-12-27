import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b', C = '00000000-0000-0000-0000-00000000000c'
const db = new PGlite()
const como = (uid, sql, p = []) => db.transaction(async tx => {
  await tx.query(`select set_config('teste.uid', $1, true)`, [uid ?? ''])
  await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
  return (await tx.query(sql, p)).rows
})

before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true),'')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    insert into auth.users values ('${A}'),('${B}'),('${C}');`)
  await db.exec(readFileSync(new URL('../supabase/migrations/20261227000000_inicio.sql', import.meta.url), 'utf8'))
  await como(A, `select create_household('Família','A')`)
  const [{ invite_code }] = await como(A, 'select invite_code from households')
  await como(B, `select join_household($1,'B')`, [invite_code])
  await assert.rejects(como(C, `select join_household($1,'C')`, [invite_code]), /duas pessoas/)
  await assert.rejects(como(C, `select create_household('X','C')`), /já foi criada/)
  await como(A, `insert into goals(title,area,horizon,year,private) values('segredo','pessoal','ano',2027,true),('aberta','pessoal','ano',2027,false)`)
  await como(A, `insert into goals(title,area,horizon,year) values('viagem','casal','ano',2027)`)
  await como(A, `insert into tasks(title,date,start_time,end_time,assignee_id,private,show_busy) values
    ('surpresa','2027-01-05','10:00','11:00','${A}',true,true),('oculta','2027-01-05','15:00',null,'${A}',true,false),
    ('minha','2027-01-05',null,null,'${A}',false,false),('dos dois','2027-01-05',null,null,null,false,false)`)
})

test('item privado só aparece para o dono', async () => {
  assert.equal((await como(A, 'select * from goals')).length, 3)
  assert.deepEqual((await como(B, 'select title from goals order by title')).map(r => r.title), ['aberta', 'viagem'])
  assert.deepEqual((await como(B, 'select title from tasks order by title')).map(r => r.title), ['dos dois', 'minha'])
})
test('"ocupado" só mostra horário, e só quando autorizado', async () => {
  const r = await como(B, `select * from busy_slots('2027-01-01','2027-01-31')`)
  assert.equal(r.length, 1)
  assert.deepEqual(Object.keys(r[0]).sort(), ['date', 'end_time', 'start_time', 'user_id'])
  assert.equal((await como(A, `select * from busy_slots('2027-01-01','2027-01-31')`)).length, 0)
})
test('o outro não altera nem apaga o que é privado ou pessoal', async () => {
  assert.equal((await como(B, `update goals set title='x' where area='pessoal' returning id`)).length, 0)
  assert.equal((await como(B, `delete from goals where area='pessoal' returning id`)).length, 0)
  assert.equal((await como(B, `update tasks set done=true where title<>'dos dois' returning id`)).length, 0)
  assert.equal((await como(B, `delete from tasks where title<>'dos dois' returning id`)).length, 0)
})
test('itens compartilhados: os dois editam, mas ninguém toma para si', async () => {
  assert.equal((await como(B, `update goals set current_value=5 where area='casal' returning id`)).length, 1)
  assert.equal((await como(B, `update tasks set done=true where title='dos dois' returning id`)).length, 1)
  await assert.rejects(como(B, `update tasks set owner_id='${B}' where title='dos dois'`), /dono/)
  await assert.rejects(como(B, `update goals set area='pessoal', private=true where area='casal'`))
  await assert.rejects(como(B, `insert into tasks(title,date,owner_id) values('x','2027-01-05','${A}')`))
})
test('estranhos e visitantes sem login não veem nada', async () => {
  for (const t of ['households', 'profiles', 'children', 'goals', 'tasks']) {
    assert.equal((await como(C, `select * from ${t}`)).length, 0)
    await assert.rejects(como(null, `select * from ${t}`), /permission denied/)
  }
  assert.equal((await como(C, `select * from busy_slots('2027-01-01','2027-01-31')`)).length, 0)
  await assert.rejects(como(null, `select * from busy_slots('2027-01-01','2027-01-31')`), /permission denied/)
})
test('credenciais do Google são inacessíveis pelo app', async () => {
  for (const t of ['google_tokens', 'google_states', 'calendar_links'])
    await assert.rejects(como(A, `select * from ${t}`), /permission denied/)
})
