import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, C, criarBanco } from './banco.mjs'
let como, fam, mercado, secreta
const enviar = async (u, nome) => { const p = `${fam}/${u}/${nome}`; await como(u, `insert into storage.objects(bucket_id,name) values('notas',$1)`, [p]); return p }
const finalizar = (u, lista, itens, nota) => como(u, `select finish_purchase($1,$2,'Loja','2027-01-05',50.9,$3) id`, [lista, itens, nota])
const item = async (u, lista, t) => (await como(u, `insert into list_items(list_id,title) values($1,$2) returning id`, [lista, t]))[0].id

after(() => como.fechar())
before(async () => {
  como = await criarBanco()
  fam = (await como(A, `select create_household('F','A') id`))[0].id
  const [{ invite_code }] = await como(A, 'select invite_code from households')
  await como(B, `select join_household($1,'B')`, [invite_code])
  mercado = (await como(A, `select id from lists where name='Mercado'`))[0].id
  secreta = (await como(A, `insert into lists(name,private) values('Presente',true) returning id`))[0].id
})
test('começa com as quatro listas e aceita novas', async () => {
  assert.deepEqual((await como(B, 'select name from lists order by created_at')).map(r => r.name), ['Mercado', 'Roupas', 'Utensílios', 'Manutenções'])
  await como(B, `insert into lists(name) values('Farmácia')`)
  assert.equal((await como(A, `select * from lists where name='Farmácia'`)).length, 1)
})
test('sem nota fiscal a compra não finaliza', async () => {
  const i = await item(B, mercado, 'Leite')
  for (const nota of [null, '', `${fam}/${A}/nao-enviada.jpg`]) await assert.rejects(finalizar(A, mercado, [i], nota), /nota fiscal é obrigatória/)
  await assert.rejects(como(A, `insert into purchases(list_id,owner_id,store,date,total,receipt_path) values($1,$2,'x','2027-01-01',1,'x')`, [mercado, A]), /permission denied/)
  await assert.rejects(como(A, `update list_items set purchase_id=gen_random_uuid()`), /permission denied/)
  const alheia = await enviar(B, 'b.jpg')
  await assert.rejects(finalizar(A, mercado, [i], alheia), /nota fiscal é obrigatória/)
  await finalizar(A, mercado, [i], await enviar(A, '1.jpg'))
  assert.equal((await como(B, 'select * from purchases')).length, 1)
  assert.equal((await como(B, `update list_items set title='x' where id=$1 returning id`, [i])).length, 0)
  await assert.rejects(finalizar(B, mercado, [i], alheia), /lista mudou/)
  await assert.rejects(como(A, 'delete from lists where id=$1', [mercado]), /foreign key/)
})
test('apagar a compra devolve os itens para a lista', async () => {
  const i = await item(A, mercado, 'Pão')
  const [{ id }] = await finalizar(A, mercado, [i], await enviar(A, '2.jpg'))
  await como(B, 'delete from purchases where id=$1', [id])
  assert.equal((await como(A, 'select purchase_id from list_items where id=$1', [i]))[0].purchase_id, null)
})
test('lista, itens e nota privados só aparecem para o dono', async () => {
  const i = await item(A, secreta, 'Anel'), nota = await enviar(A, 'anel.jpg')
  await finalizar(A, secreta, [i], nota)
  assert.equal((await como(B, 'select * from lists where id=$1', [secreta])).length, 0)
  assert.equal((await como(B, 'select * from list_items where list_id=$1', [secreta])).length, 0)
  assert.equal((await como(B, 'select * from purchases where list_id=$1', [secreta])).length, 0)
  assert.equal((await como(B, 'select * from storage.objects where name=$1', [nota])).length, 0)
  assert.equal((await como(A, 'select * from storage.objects where name=$1', [nota])).length, 1)
  assert.equal((await como(B, 'select * from storage.objects where name like $1', ['%/1.jpg'])).length, 1)
  await assert.rejects(item(B, secreta, 'x'))
  await assert.rejects(finalizar(B, secreta, [i], await enviar(B, 'z.jpg')), /não encontrada/)
  await assert.rejects(como(B, `update lists set private=true where id=$1`, [mercado]), /não pode virar privada/)
})
test('estranhos não veem nem enviam nada', async () => {
  for (const t of ['lists', 'list_items', 'purchases']) {
    assert.equal((await como(C, `select * from ${t}`)).length, 0)
    await assert.rejects(como(null, `select * from ${t}`), /permission denied/)
  }
  assert.equal((await como(C, 'select * from storage.objects')).length, 0)
  await assert.rejects(enviar(C, 'x.jpg'))
})
