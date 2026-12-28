import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, C, criarBanco } from './banco.mjs'
import { traduzir, conciliar, diaBR, lerChaves } from '../supabase/functions/banco/nucleo.js'
import { parecido, grupos } from '../app/financas/contas.js'
const tx = (id, o = {}) => ({ id, accountId: 'k', description: 'Loja', amount: 10, type: 'DEBIT', status: 'POSTED', date: '2026-12-10T03:00:00.000Z', category: 'Groceries', ...o })
const cartao = (transacoes, faturas = [{ id: 'f1', dueDate: '2027-01-05T03:00:00.000Z' }]) => traduzir({ tipo: 'CREDIT', transacoes, faturas }, '2026-12-01')

test('conta: só o que já saiu, com pagamento de fatura e transferência própria ignorados', () => {
  const r = traduzir({ tipo: 'BANK', transacoes: [tx('1', { amount: -50.555 }), tx('2', { status: 'PENDING' }), tx('3', { date: '2026-11-30T12:00:00Z' }), tx('4', { type: 'CREDIT', category: 'Salary', amount: 3000 }),
    tx('5', { description: 'PAGAMENTO DE FATURA', category: 'x' }), tx('6', { category: 'Same person transfer - PIX' }), tx('7', { category: 'Credit card payment' }), tx('8', { amount: 0 })] }, '2026-12-01')
  assert.deepEqual(r.map(x => [x.bank_id, x.kind, x.category, x.ignored]), [['1', 'gasto', 'Mercado', false], ['4', 'entrada', 'Salário', false], ['5', 'gasto', 'Outros', true], ['6', 'gasto', 'Outros', true], ['7', 'gasto', 'Outros', true]])
  assert.equal(diaBR('2026-12-11T01:00:00.000Z'), '2026-12-10')
  assert.equal(diaBR('2026-12-11T00:00:00.000Z'), '2026-12-11')
})
test('cartão: mês do vencimento, parcelas juntas, estorno e pagamento', () => {
  const m = o => ({ creditCardMetadata: o })
  const r = cartao([tx('1', m({ billId: 'f1', billForecastDate: '2026-12' })), tx('2', { status: 'PENDING', ...m({ billForecastDate: '2027-01' }) }), tx('velha', m({ billForecastDate: '2026-10' })),
    tx('3', { description: 'PNEU 02/03', ...m({ billId: 'f1', billForecastDate: '2026-12', installmentNumber: 2, totalInstallments: 3, purchaseDate: '2026-11-02' }) }),
    tx('4', { description: 'PNEU 03/03', status: 'PENDING', ...m({ billForecastDate: '2027-01', installmentNumber: 3, totalInstallments: 3, purchaseDate: '2026-11-02' }) }),
    tx('5', { type: 'CREDIT', amount: -10, description: 'Estorno loja', ...m({ billId: 'f1' }) }), tx('6', { type: 'CREDIT', amount: -900, description: 'Pagamento recebido', ...m({ billId: 'f1' }) })])
  assert.deepEqual(r.map(x => [x.bank_id, x.month, x.kind, x.ignored]), [['1', '2027-01-01', 'gasto', false], ['2', '2027-02-01', 'gasto', false], ['3', '2027-01-01', 'gasto', false], ['4', '2027-02-01', 'gasto', false], ['5', '2027-01-01', 'entrada', false], ['6', '2027-01-01', 'entrada', true]])
  assert.deepEqual([r[2].title, r[2].part, r[2].purchase === r[3].purchase], ['PNEU', 2, true])
  assert.deepEqual(grupos(r.map(x => ({ ...x, id: x.bank_id }))).map(g => g.ids), [['1'], ['2'], ['3', '4'], ['5']])
})
test('compra que volta com outro código não duplica', () => {
  const [a, b] = cartao([tx('1'), tx('2', { amount: 20 })]).map((x, i) => ({ ...x, id: 'g' + i, amount: String(x.amount), entry_id: i ? null : 'e' }))
  assert.deepEqual(conciliar([a, b], cartao([tx('1'), tx('2', { amount: 20 })])), { novas: [], mudar: [], apagar: [] })
  const r = conciliar([a, b], cartao([tx('novo', { date: '2026-12-28T03:00:00Z' }), tx('outra', { amount: 99 })]))
  assert.deepEqual([r.novas.map(x => x.bank_id), r.mudar.map(x => [x.id, x.bank_id]), r.apagar], [['outra'], [['g0', 'novo']], ['g1']])
  assert.equal('ignored' in r.mudar[0], false)
  const dois = conciliar([a], cartao([tx('x'), tx('y')]))
  assert.deepEqual([dois.mudar.length, dois.novas.length], [1, 1])
})
test('reconhece o que já foi lançado à mão', () => {
  const l = (id, o) => ({ id, kind: 'gasto', amount: 10, date: '2026-12-09', month: '2026-12-01', part: 1, parts: 1, owner_id: 'a', ...o }), x = { kind: 'gasto', amount: 10, date: '2026-12-10', month: '2026-12-01', part: 1, parts: 1 }
  assert.equal(parecido({ banco: [], lancamentos: [l('longe', { date: '2026-12-01' }), l('outro', { amount: 11 }), l('sim')] }, x)?.id, 'sim')
  assert.equal(parecido({ banco: [{ entry_id: 'sim' }], lancamentos: [l('sim')] }, x), undefined)
})

let como, idA
before(async () => {
  como = await criarBanco()
  await como(A, `select create_household('F','A')`)
  await como(B, `select join_household($1,'B')`, [(await como(A, 'select invite_code from households'))[0].invite_code])
  idA = (await como.servidor(`insert into fin_bank(owner_id,bank_id,account,kind,title,category,amount,date,month,part,parts,purchase) values ('${A}','1','cartao','gasto','Pneu','Outros',10,'2026-12-02','2027-01-01',2,3,'p'),('${A}','2','cartao','gasto','Pneu','Outros',10,'2026-12-02','2027-02-01',3,3,'p') returning id`)).map(x => x.id)
})
after(() => como.fechar())
test('compras do banco são só do dono e lançam tudo de uma vez', async () => {
  for (const u of [B, C]) assert.equal((await como(u, 'select * from fin_bank')).length, 0)
  await assert.rejects(como(null, 'select * from fin_bank'), /permission denied/)
  await assert.rejects(como(A, 'update fin_bank set amount=1'), /permission denied/)
  await assert.rejects(como(A, `insert into fin_bank_owners(user_id,slot) values('${A}',2)`), /permission denied/)
  const lancar = (u, ids) => como(u, `select fin_launch($1,'Pneu do carro','Transporte',false,null)`, [ids])
  await assert.rejects(lancar(B, idA), /já foi lançada/)
  await lancar(A, idA)
  const e = await como(A, 'select * from fin_entries order by part')
  assert.deepEqual([e.length, e[0].group_id === e[1].group_id, e[0].part, e[1].parts], [2, true, 2, 3])
  await assert.rejects(lancar(A, idA), /já foi lançada/)
  assert.equal((await como(B, 'select * from fin_entries')).length, 0)
  await como(A, 'delete from fin_entries where group_id=$1', [e[0].group_id])
  assert.equal((await como(A, 'select * from fin_bank where entry_id is null and ignored')).length, 2) // apagado não volta sozinho
})

test('ligar o banco: confere o que foi colado', () => {
  const id = '0f0e0d0c-0b0a-4908-8706-050403020100', b = { client_id: ' abc ', client_secret: 'segredo', itens: `${id}, ${id}\n` }
  assert.deepEqual(lerChaves(b), { client_id: 'abc', client_secret: 'segredo', items: [id] })
  for (const x of [undefined, { ...b, client_id: '' }, { ...b, client_secret: 'a b' }]) assert.match(lerChaves(x).erro, /Client ID/)
  for (const itens of ['', 'abc', `${id} minhasenha`]) assert.match(lerChaves({ ...b, itens }).erro, /Item ID/)
})
test('chaves do banco são inacessíveis pelo app, até para o dono', async () => {
  await como.servidor(`insert into fin_bank_keys(user_id,client_id,client_secret,items) values ('${B}','i','s','{x}')`)
  await como.servidor(`insert into fin_bank_owners(user_id,slot) values ('${B}',null)`)
  for (const u of [A, B, null]) for (const q of ['select * from fin_bank_keys', 'delete from fin_bank_keys', `update fin_bank_keys set client_id='z'`]) await assert.rejects(como(u, q), /permission denied/)
  assert.equal((await como(B, 'select slot from fin_bank_owners')).length, 1)
  await como(B, `update fin_bank_owners set hidden='{k}'`)
  await como(A, `update fin_bank_owners set hidden='{z}'`)
  assert.deepEqual((await como(B, 'select hidden from fin_bank_owners'))[0].hidden, ['k'])
  for (const c of ['slot=1', `extra_items='{x}'`]) await assert.rejects(como(B, `update fin_bank_owners set ${c}`), /permission denied/)
  assert.equal((await como(A, `select * from fin_bank_owners where user_id='${B}'`)).length, 0)
})
