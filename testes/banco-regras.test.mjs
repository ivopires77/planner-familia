import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, criarBanco } from './banco.mjs'
import { traduzir, casar, conciliar, mudarDeFatura } from '../supabase/functions/banco/nucleo.js'
import { sugestao, cartaoDe, semLoja, pedaco, eventual, regraDe, resumo } from '../app/financas/contas.js'
const tx = (id, o = {}) => ({ id, accountId: 'k', description: 'Loja', amount: 10, type: 'DEBIT', status: 'POSTED', date: '2026-12-10T03:00:00.000Z', category: '', ...o })
const conta = (l, accountId = 'k') => traduzir({ tipo: 'BANK', nome: 'Conta 12345-6', transacoes: l.map(x => ({ ...x, accountId })) }, '2026-12-01')
const guardar = l => l.map((x, i) => ({ ...x, id: 'g' + i, entry_id: null }))

test('débito devolvido não conta, e fica só a última tentativa', () => {
  const dia = d => [100, 100, 50].flatMap((v, i) => [tx(`s${d}${i}`, { description: 'DEB PARCELA', amount: -v, date: `2026-12-${d}T12:00:00Z` }), tx(`e${d}${i}`, { description: 'ESTORNO DEB', type: 'CREDIT', amount: v, date: `2026-12-${d}T12:00:00Z` })])
  const l = casar(conta([...dia(10), ...dia(11), tx('real', { amount: -100, date: '2026-12-05T12:00:00Z' }), tx('sobra', { description: 'ESTORNO', type: 'CREDIT', amount: 7 })]))
  assert.deepEqual(l.filter(x => !x.ignored).map(x => x.bank_id), ['real', 'sobra'])
  assert.deepEqual(conciliar([], l).novas.map(x => x.bank_id), ['s110', 's111', 's112', 'real', 'sobra'])
  assert.equal('velha' in conciliar([], l).novas[0], false)
  assert.equal(l[0].source_name, 'Conta')
})
test('estorno que chega depois: some da lista, ou avisa se já foi lançado', () => {
  const s = tx('s', { description: 'DEB', amount: -30 }), e = tx('e', { description: 'DEVOLUCAO DEB', type: 'CREDIT', amount: 30, date: '2026-12-11T12:00:00Z' })
  const [g] = guardar(casar(conta([s])))
  assert.deepEqual(conciliar([g], casar(conta([s, e]))).mudar.map(x => [x.reason, x.ignored]), [['estorno', true]])
  assert.deepEqual(conciliar([{ ...g, entry_id: 'x' }], casar(conta([s, e]))).mudar.map(x => [x.reason, x.ignored]), [['estorno', undefined]])
  assert.deepEqual(conciliar([{ ...g, reason: 'estorno', ignored: false }], casar(conta([s, e]))).mudar, [])
})
test('entre contas próprias, dinheiro de passagem e empréstimo', () => {
  const l = casar([...conta([tx('1', { description: 'PIX ENVIADO', amount: -200 }), tx('p1', { description: 'TED FULANO', amount: -77 }), tx('p2', { description: 'PIX BELTRANO', type: 'CREDIT', amount: 77 }), tx('emp', { description: 'PARCELA EMPRESTIMO', category: 'Same person transfer', amount: -9 })], 'a'), ...conta([tx('2', { description: 'PIX RECEBIDO', type: 'CREDIT', amount: 200 })], 'b')])
  assert.deepEqual(l.map(x => [x.bank_id, x.reason, x.ignored]), [['1', 'propria', true], ['p1', 'passagem', false], ['p2', 'passagem', false], ['emp', null, false], ['2', 'propria', true]])
})
test('parcelas com a mesma data são espalhadas pelos meses', () => {
  const f = [{ id: 'f', dueDate: '2026-12-07T03:00:00Z', billClosingDate: '2026-11-28T03:00:00Z' }], c = l => traduzir({ tipo: 'CREDIT', transacoes: l, faturas: f }, '2026-12-01').map(x => [x.part, x.parts, x.month.slice(0, 7)])
  const n = (i, t, o = {}) => tx('p' + i, { status: 'PENDING', creditCardMetadata: { installmentNumber: i, totalInstallments: t }, ...o })
  assert.deepEqual(c([1, 2, 3].map(i => n(i, 3))), [[1, 3, '2027-01'], [2, 3, '2027-02'], [3, 3, '2027-03']])
  assert.deepEqual(c([n(1, 2), n(2, 2, { date: '2027-01-10T03:00:00Z' })]), [[1, 2, '2027-01'], [2, 2, '2027-02']])
  assert.deepEqual(c([1, 2].map(i => tx('d' + i, { description: `PNEU 0${i}/02` }))), [[1, 2, '2027-01'], [2, 2, '2027-02']])
  assert.deepEqual(c([tx('data', { description: 'FEIRA 05/12' })]), [[1, 1, '2027-01']])
  assert.deepEqual(c([tx('so', { description: 'PNEU PARC 02/05' })]), [[2, 5, '2027-02']])
  const iguais = q => Array.from({ length: q }, (_, i) => tx('i' + i, { status: 'PENDING', order: i }))
  assert.deepEqual(c(iguais(12)).map(x => x[2]).at(-1), '2027-12')
  assert.deepEqual(c(iguais(3)).map(x => x[1]), [1, 1, 1])
  assert.deepEqual(c([tx('noFim', { date: '2026-12-28T12:00:00Z' })]), [[1, 1, '2027-02']])
})
test('regra por nome, sugestão, cartão certo e renda eventual', () => {
  const b = (id, title, o) => ({ id, title, kind: 'gasto', category: 'Outros', account: 'cartao', source: 'c1', date: '2026-12-01', entry_id: null, ...o })
  const d = { regras: [{ kind: 'gasto', match: 'univervideo', category: 'Lazer', shared: true }, { kind: 'gasto', match: 'uni', category: 'Escola', shared: false }], cartoes: [{ id: 'k1' }, { id: 'k2' }],
    banco: [b('1', 'PADARIA 12', { entry_id: 'e1' }), b('2', 'COMPRA NO DEBITO', { entry_id: 'e2' })], lancamentos: [{ id: 'e1', title: 'Pão', category: 'Mercado', shared: true, card_id: 'k2' }, { id: 'e2', title: 'Farmácia', category: 'Saúde', card_id: 'k2' }] }
  for (const t of ['UNIVER VIDEO', 'UNIVER* UNIVER VIDEO', 'Univervídeo']) assert.equal(sugestao(d, b('x', t)).category, 'Lazer')
  assert.equal(sugestao(d, b('x', 'UNIMED')).category, 'Escola')
  assert.equal(regraDe(d, b('x', 'UNIVERVIDEO', { kind: 'entrada' })), undefined)
  assert.deepEqual(sugestao(d, b('x', 'Padaria 99')), { title: 'Pão', category: 'Mercado', shared: true, extra: false })
  assert.equal(sugestao(d, b('x', 'Compra no débito')).title, 'Compra no débito')
  assert.deepEqual([semLoja(b('x', 'Compra no débito')), semLoja(b('x', 'PIX JOAO')), pedaco(b('x', 'COMPRA CARTAO HAVAN 22')), pedaco(b('x', 'BOLETO ESCOLA'))], [true, false, 'HAVAN', 'ESCOLA'])
  assert.deepEqual([cartaoDe(d, b('x', 'a')), cartaoDe(d, b('x', 'a', { source: 'c2' }))], ['k2', null])
  assert.deepEqual(['13º SALARIO', 'Reembolso', 'Salário'].map(title => eventual({ kind: 'entrada', title })), [true, true, false])
  const e = (amount, extra) => ({ kind: 'entrada', amount, extra, month: '2026-12-01', category: 'x', shared: false }), r = resumo({ lancamentos: [e(100, false), e(40, true)], contas: [], cartoes: [], faturas: [] }, '2026-12-01', 'tudo')
  assert.deepEqual([r.entrou, r.eventual], [14000, 4000])
})

let como
before(async () => { como = await criarBanco(); await como(A, `select create_household('F','A')`); await como(B, `select join_household($1,'B')`, [(await como(A, 'select invite_code from households'))[0].invite_code]) })
after(() => como.fechar())
test('banco: mês escolhido, eventual e regras só do dono', async () => {
  const [x, y] = await como.servidor(`insert into fin_bank(owner_id,bank_id,account,kind,title,category,amount,date,month) values ('${A}','1','conta','entrada','13','Salário',10,'2026-11-30','2026-11-01'),('${A}','2','conta','gasto','Boleto','Casa',10,'2026-12-30','2026-12-01') returning id`)
  await como(A, `select fin_launch($1,'13º','Salário',false,null,0,true)`, [[x.id]])
  await como(A, `select fin_launch($1,'Boleto','Casa',false,null,1,true)`, [[y.id]])
  assert.deepEqual((await como(A, `select month::text m, extra from fin_entries order by month`)).map(r => [r.m, r.extra]), [['2026-11-01', true], ['2027-01-01', false]])
  await como(A, `insert into fin_rules(kind,match,category) values('gasto','havan','Casa')`)
  assert.equal((await como(B, 'select * from fin_rules')).length, 0)
  await assert.rejects(como(null, 'select * from fin_rules'), /permission denied/)
  await assert.rejects(como(B, `insert into fin_rules(owner_id,kind,match,category) values('${A}','gasto','abc','Casa')`), /permission denied/)
  await assert.rejects(como(A, `insert into fin_rules(kind,match,category) values('gasto','A B','Casa')`), /check constraint/)
  await assert.rejects(como(A, `insert into fin_entries(kind,title,category,amount,date,month,extra) values('gasto','x','Casa',1,'2026-12-01','2026-12-01',true)`), /check constraint/)
})

test('parcelas futuras que o banco põe todas na próxima fatura são espalhadas', () => {
  const p = (dia, n, meta) => ({ id: `${dia}-${n}`, accountId: 'k', description: 'PARCELAMENTO', amount: 10 + n, type: 'DEBIT', status: 'POSTED', date: `${dia}T03:00:00.000Z`, category: '', creditCardMetadata: { installmentNumber: n, totalInstallments: 4, ...meta } })
  const faturas = [{ id: 'f', dueDate: '2026-12-07T03:00:00.000Z' }], prox = { billForecastDate: '2027-01-01' }
  const ver = (l, f = faturas) => Object.fromEntries(traduzir({ tipo: 'CREDIT', transacoes: l, faturas: f }, '2026-12-01', '2026-12-27').map(x => [x.bank_id.slice(5), x.month.slice(0, 7)]))
  // Duas compras com o mesmo nome, em pontos diferentes do parcelamento.
  assert.deepEqual(ver([p('2026-11-07', 1, { billId: 'f' }), ...[4, 2, 3].map(n => p('2026-11-07', n, prox)), p('2026-10-07', 2, { billId: 'f' }), ...[3, 4].map(n => p('2026-10-07', n, prox))]),
    { '11-07-1': '2026-12', '11-07-2': '2027-01', '11-07-3': '2027-02', '11-07-4': '2027-03', '10-07-2': '2026-12', '10-07-3': '2027-01', '10-07-4': '2027-02' })
  // Já na fatura vencida, o banco cobrou tudo junto: fica como está. Na fatura aberta, espalha.
  const juntas = [1, 2].map(n => p('2026-11-07', n, { billId: 'f' }))
  assert.deepEqual(ver(juntas), { '11-07-1': '2026-12', '11-07-2': '2026-12' })
  assert.deepEqual(ver(juntas, [{ id: 'f', dueDate: '2027-01-07T03:00:00.000Z' }]), { '11-07-1': '2027-01', '11-07-2': '2027-02' })
})

test('fatura fechada: compra pendente vai para a seguinte, e o lançamento acompanha o banco', () => {
  const f = [{ id: 'dez', dueDate: '2026-12-05T03:00:00Z' }, { id: 'jan', dueDate: '2027-01-05T03:00:00Z' }]
  const t = (id, dia, status, meta) => ({ id, accountId: 'k', description: 'LOJA ' + id, amount: 10, type: 'DEBIT', status, date: dia + 'T15:00:00Z', creditCardMetadata: meta })
  const l = [t('a', '2026-11-20', 'POSTED', { billId: 'dez' }), t('b', '2026-12-28', 'POSTED', { billId: 'jan' }), t('c', '2026-12-30', 'PENDING', { billForecastDate: '2027-01-01' }), t('d', '2027-01-03', 'PENDING', { billForecastDate: '2027-02-01' })]
  const ver = faturas => Object.fromEntries(traduzir({ tipo: 'CREDIT', transacoes: l, faturas }, '2026-12-01', '2027-01-02').map(x => [x.bank_id, x.month]))
  assert.deepEqual(ver(f), { a: '2026-12-01', b: '2027-01-01', c: '2027-02-01', d: '2027-02-01' })
  const g = (id, o = {}) => ({ id, entry_id: 'e' + id, account: 'cartao', month: '2026-12-01', ...o })
  assert.deepEqual(mudarDeFatura([g('1'), g('2', { entry_id: null }), g('3', { account: 'conta' }), g('4')], [...['1', '2', '3'].map(id => ({ id, month: '2027-01-01' })), { id: '4', month: '2026-12-01' }]), [{ id: 'e1', de: '2026-12-01', month: '2027-01-01' }])
})
