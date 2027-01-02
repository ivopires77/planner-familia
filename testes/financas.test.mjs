import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, C, criarBanco } from './banco.mjs'
import { planejar } from '../supabase/functions/agenda/nucleo.js'
import { faturaDe, parcelar, lerValor, vencimento, resumo, contasDoMes, usoDoLimite, somarMes, planoDeDividas, orcamento, tirarDe, semLugar, lugares, categoriaDoLugar, mesDaCompra, faturas, fixasNoCartao } from '../app/financas/contas.js'
let como, fam
const um = async (u, sql, p) => (await como(u, sql, p))[0]
const lancar = (u, x) => um(u, `insert into fin_entries(${Object.keys(x)}) values(${Object.keys(x).map((_, i) => `$${i + 1}`)}) returning *`, Object.values(x))
const gasto = { kind: 'gasto', title: 'X', category: 'Mercado', amount: 10, date: '2027-01-05', month: '2027-01-01' }
before(async () => {
  como = await criarBanco()
  fam = (await um(A, `select create_household('F','A') id`)).id
  await como(B, `select join_household($1,'B')`, [(await um(A, 'select invite_code from households')).invite_code])
})
after(() => como.fechar())

test('cada um vê só o seu e o que é da casa', async () => {
  const meu = await lancar(A, gasto), casa = await lancar(A, { ...gasto, shared: true })
  assert.deepEqual((await como(B, 'select id from fin_entries')).map(x => x.id), [casa.id])
  assert.equal((await como(B, 'update fin_entries set amount=1 where id=$1 returning id', [meu.id])).length, 0)
  assert.equal((await como(B, 'delete from fin_entries where id=$1 returning id', [meu.id])).length, 0)
  assert.equal((await como(B, 'update fin_entries set amount=20 where id=$1 returning id', [casa.id])).length, 1)
  await assert.rejects(como(B, 'update fin_entries set shared=false where id=$1', [casa.id]), /row-level security/)
  await assert.rejects(como(B, 'update fin_entries set owner_id=$1', [B]), /permission denied/)
  await assert.rejects(lancar(B, { ...gasto, owner_id: A }), /permission denied/)
  assert.equal((await como(A, 'update fin_entries set shared=false where id=$1 returning id', [casa.id])).length, 1)
  assert.equal((await como(B, 'select id from fin_entries')).length, 0)
  for (const [t, c, v] of [['fin_cards', 'name,closing_day,due_day', `'x',1,10`], ['fin_bills', 'title,category,amount,due_day,first_month', `'x','Casa',1,5,'2027-01-01'`], ['fin_savings', 'title,target', `'x',10`], ['fin_limits', 'category,amount', `'Casa',10`]]) {
    await como(A, `insert into ${t}(${c}) values(${v})`)
    assert.equal((await como(B, `select * from ${t}`)).length, 0, t)
    await assert.rejects(como(A, `update ${t} set shared=true`), /permission denied/)
  }
})
test('estranhos não veem nem lançam nada', async () => {
  for (const t of ['fin_cards', 'fin_bills', 'fin_savings', 'fin_limits', 'fin_entries', 'fin_invoices']) {
    assert.equal((await como(C, `select * from ${t}`)).length, 0)
    await assert.rejects(como(null, `select * from ${t}`), /permission denied/)
  }
  await assert.rejects(lancar(C, gasto))
  await assert.rejects(como(A, `select * from fin_due($1,'2027-01-01','2027-02-01')`, [fam]), /permission denied/)
})
test('pagamento e depósito seguem a conta, sem repetir nem usar o do outro', async () => {
  const b = await um(A, `insert into fin_bills(shared,title,category,amount,due_day,first_month) values(true,'Luz','Casa',100,10,'2027-01-01') returning id`)
  assert.equal((await lancar(B, { ...gasto, bill_id: b.id })).shared, true)
  await assert.rejects(lancar(A, { ...gasto, bill_id: b.id }), /unique/)
  const s = await um(A, `insert into fin_savings(title,target) values('Surpresa',500) returning id`), c = await um(A, `insert into fin_cards(name,closing_day,due_day) values('Meu',1,10) returning id`)
  assert.equal((await lancar(A, { ...gasto, kind: 'guardar', saving_id: s.id, shared: true })).shared, false)
  await assert.rejects(lancar(B, { ...gasto, kind: 'guardar', saving_id: s.id }), /não encontrada/)
  await assert.rejects(lancar(B, { ...gasto, card_id: c.id }), /não encontrado/)
  await assert.rejects(como(B, `insert into fin_invoices values($1,'2027-01-01','2027-01-10')`, [c.id]), /row-level security/)
  const e = await lancar(A, { ...gasto, card_id: c.id })
  await como(A, 'delete from fin_cards where id=$1', [c.id])
  assert.equal((await um(A, 'select card_id from fin_entries where id=$1', [e.id])).card_id, null)
  await assert.rejects(lancar(A, { ...gasto, amount: -5 }), /check/)
})
test('vencimentos vão para a agenda certa', async () => {
  await como(A, `insert into fin_bills(shared,title,category,amount,due_day,remind_days,first_month) values(true,'Escola','Filhos',900,31,1,'2027-02-01'),(false,'Curso','Outros',50,5,0,'2027-02-01')`)
  const l = await como.servidor(`select *, date::text date, start_time::text start_time from fin_due($1,'2027-01-15','2027-03-20')`, [fam])
  assert.deepEqual(l.map(x => `${x.title} ${x.date} ${x.remind_min}`).sort(), ['Pagar: Curso 2027-02-05 0', 'Pagar: Curso 2027-03-05 0', 'Pagar: Escola 2027-02-28 1440'])
  assert.equal(planejar(l, [], A, 'America/Sao_Paulo').gravar.length, 3)
  const deB = planejar(l, [], B, 'America/Sao_Paulo').gravar
  assert.deepEqual(deB.map(x => [x.e.summary, x.e.start.dateTime]), [['Pagar: Escola', '2027-02-28T09:00:00']])
})
test('faturas, parcelas e valores', () => {
  const c = { closing_day: 28, due_day: 5 }, k = { closing_day: 5, due_day: 12 }
  assert.deepEqual([faturaDe('2026-12-10', c), faturaDe('2026-12-28', c), faturaDe('2027-01-04', k), faturaDe('2027-01-05', k), faturaDe('2027-02-28', { closing_day: 31, due_day: 10 })],
    ['2027-01-01', '2027-02-01', '2027-01-01', '2027-02-01', '2027-04-01'])
  assert.deepEqual(parcelar(10000, 3).map(p => p.valor), [3334, 3333, 3333])
  assert.deepEqual(parcelar(10000, 3, 3), [{ part: 3, valor: 3333 }])
  assert.throws(() => parcelar(2, 3))
  assert.deepEqual(['1.234,56', '1234.56', 'R$ 1.234', '10', '0,5'].map(lerValor), [123456, 123456, 123400, 1000, 50])
  for (const v of ['', '0', '-5', 'abc', '1,234']) assert.throws(() => lerValor(v), v)
  assert.equal(vencimento('2027-02-01', 31), '2027-02-28')
  assert.equal(somarMes('2026-12-01', 1), '2027-01-01')
})
test('resumo do mês não conta a fatura nem a conta duas vezes', () => {
  const m = '2027-01-01', e = (kind, amount, x = {}) => ({ kind, amount, date: '2027-01-05', month: m, part: 1, parts: 1, category: 'Mercado', shared: true, owner_id: 'a', ...x })
  const d = { cartoes: [{ id: 'c', name: 'N', closing_day: 28, due_day: 10, shared: true }], faturas: [], contas: [{ id: 'b1', title: 'Luz', amount: 100, due_day: 5, first_month: m, shared: true }, { id: 'b2', title: 'Água', amount: 50, due_day: 5, first_month: m, shared: true }],
    lancamentos: [e('entrada', 1000), e('gasto', 200, { card_id: 'c', date: '2026-12-10' }), e('gasto', 110.1, { bill_id: 'b1', category: 'Casa' }), e('guardar', 100, { saving_id: 's' }), e('gasto', 30, { shared: false })] }
  const r = resumo(d, m, 'casa')
  assert.deepEqual([r.entrou, r.gastou, r.saiu, r.naFatura, r.guardou, r.sobrou, r.falta], [100000, 11010, 31010, 20000, 10000, 58990, 5000])
  assert.equal(resumo(d, m, 'meu').gastou, 3000)
  assert.deepEqual(contasDoMes(d, m).map(c => [c.nome, c.valor, c.pago]), [['Água', 5000, false], ['Luz', 11010, true], ['Fatura N', 20000, false]])
  assert.deepEqual(['2026-12-01', m].map(x => usoDoLimite(d, { category: 'Mercado', shared: true }, x)), [20000, 0])
})

test('cartão: a compra conta no mês dela e a fatura no mês em que vence', () => {
  const c = { id: 'c', name: 'N', closing_day: 30, due_day: 5, shared: false }, c2 = { ...c, id: 'c2', closing_day: 3, due_day: 10 }, dez = '2026-12-01', jan = '2027-01-01', fev = '2027-02-01'
  const e = (id, amount, date, month, o = {}) => ({ id, kind: 'gasto', amount, date, month, card_id: 'c', part: 1, parts: 1, category: 'Mercado', shared: false, ...o })
  const d = { cartoes: [c, c2], faturas: [{ card_id: 'c', month: dez }], contas: [], banco: [], lancamentos: [e('1', 100, '2026-11-10', dez), e('2', 40, '2026-12-10', jan), e('3', 7, '2026-12-30', fev), e('4', 20, '2026-12-11', dez, { card_id: null }),
    ...[0, 1, 2].map(i => e(`p${i}`, 10, '2026-12-05', somarMes(jan, i), { part: i + 1, parts: 3, group_id: 'g' })), e('x', 500, '2026-12-10', jan, { hidden: true })] }
  assert.deepEqual(d.lancamentos.slice(4, 7).map(x => mesDaCompra(d, x)), [dez, jan, fev])
  // Quando o banco manda a data de cada parcela, dá no mesmo.
  assert.equal(mesDaCompra(d, e('b', 10, '2027-01-07', fev, { part: 2, parts: 3 })), jan)
  assert.deepEqual([mesDaCompra(d, e('c', 1, '2026-12-02', dez, { card_id: 'c2' })), mesDaCompra(d, e('c', 1, '2026-12-04', jan, { card_id: 'c2' }))], [dez, dez])
  const v = m => { const r = resumo(d, m, 'tudo'); return [r.gastou, r.noCartao, r.saiu, r.naFatura] }
  assert.deepEqual([v(dez), v(jan)], [[7700, 5700, 12000, 10000], [1000, 1000, 5000, 5000]])
  // No orçamento, a compra a partir do fechamento só pesa quando a fatura vence.
  const orc = m => { const o = orcamento({ ...d, orcamentos: [{ id: 'b', title: 'Mercado', category: 'Mercado', amount: 200, first_month: dez, last_month: null, shared: false }] }, m, 'tudo'); return [o.categorias[0].gasto, o.gastou] }
  assert.deepEqual([orc(dez), orc(jan), orc(fev)], [[12000, 12000], [5000, 5000], [1700, 1700]])
  const f = (m, dia) => faturas(d, m, 'tudo', dia).map(x => [x.mes, x.valor, x.vence, x.atual, x.pago])
  assert.deepEqual(f(dez, '2026-12-15'), [[dez, 10000, '2026-12-05', false, true], [jan, 5000, '2027-01-05', true, false]])
  assert.deepEqual(f(dez, '2026-12-30').at(-1), [fev, 1700, '2027-02-05', true, false])
})
test('conta tirada do resumo: gastos saem, entradas ficam', () => {
  const m = '2027-01-01', e = (id, kind, amount) => ({ id, kind, amount, month: m, category: 'Outros', shared: false }), b = (entry_id, source, kind = 'gasto') => ({ entry_id, source, kind })
  const d = { cartoes: [], faturas: [], contas: [], lancamentos: [e('1', 'gasto', 10), e('2', 'gasto', 20), e('3', 'entrada', 50), e('4', 'gasto', 5)], banco: [b('1', 'x'), b('2', 'y'), b('3', 'x', 'entrada'), b(null, 'x')], ligado: { hidden: ['x'] } }
  const r = resumo(d, m, 'tudo')
  assert.deepEqual([r.entrou, r.gastou, r.sobrou, r.oculto, r.lista.length, r.categorias[0][1]], [5000, 2500, 2500, 1000, 3, 2500])
  assert.equal(resumo({ ...d, ligado: { hidden: [] } }, m, 'tudo').gastou, 3500)
  const o = resumo({ ...d, lancamentos: d.lancamentos.map(x => x.id === '2' ? { ...x, hidden: true } : x) }, m, 'tudo')
  assert.deepEqual([o.gastou, o.oculto, o.escondidos.length], [500, 3000, 1])
})
test('entrada prevista conta até a de verdade chegar', () => {
  const m = '2027-01-01', p = (o = {}) => ({ id: 'p', owner_id: 'a', title: 'Salário', category: 'Salário', amount: 1000, due_day: 31, match: 'salario', shared: false, ...o }), e = (o = {}) => ({ id: 'e', owner_id: 'a', kind: 'entrada', title: 'Meu pagamento', category: 'Salário', amount: 995, month: m, shared: false, ...o })
  const d = (o = {}) => ({ cartoes: [], faturas: [], contas: [], lancamentos: [], banco: [], previsoes: [p()], ...o }), v = (x, mes = m, agora = '2026-12-01') => { const r = resumo(x, mes, 'tudo', agora); return [r.entrou, r.previsto, r.sobrou] }
  assert.deepEqual(v(d()), [0, 100000, 100000])
  assert.deepEqual(resumo(d(), '2027-02-01', 'tudo', m).previstas[0].dia, '2027-02-28')
  assert.deepEqual(v(d({ lancamentos: [e()], banco: [{ entry_id: 'e', title: 'RECEBIMENTO SALARIO' }] })), [99500, 0, 99500]) // reconhece pelo nome do banco
  assert.deepEqual(v(d({ lancamentos: [e({ title: 'Salário', amount: 400 })] })), [40000, 60000, 100000])
  assert.deepEqual(v(d({ lancamentos: [e({ title: '13 salário', extra: true })] })), [99500, 100000, 199500])
  assert.deepEqual(v(d({ lancamentos: [e({ title: 'Salário', owner_id: 'b' })] })), [99500, 100000, 199500])
  assert.deepEqual(v(d(), '2026-11-01'), [0, 0, 0]) // mês que já passou não tem previsão
})
test('entrada prevista: particular só o dono vê', async () => {
  await como(A, `insert into fin_incomes(title,category,amount,due_day,match,shared) values('Salário','Salário',10,5,'salario',false),('Aluguel','Extra',10,5,'aluguel',true)`)
  assert.deepEqual([(await como(A, 'select * from fin_incomes')).length, (await como(B, 'select * from fin_incomes')).length], [2, 1])
  await assert.rejects(como(null, 'select * from fin_incomes'), /permission denied/)
  await assert.rejects(como(A, `insert into fin_incomes(title,category,amount,due_day,match) values('x','Extra',1,5,'A b')`), /check constraint/)
})
test('plano de dívidas: parcelas, valor a negociar e próxima', () => {
  const x = (position, full_amount, settle_amount, parts = 1, paid_parts = 0) => ({ id: position, position, full_amount, settle_amount, parts, paid_parts, shared: false, created_at: '' })
  const p = planoDeDividas({ dividas: [x(3, 1000, null), x(1, 100, 50, 1, 1), x(2, 90, 10, 3, 1)] }, 'tudo')
  assert.deepEqual(p.lista.map(k => [k.id, k.pago, k.falta, k.proxima]), [[1, 5000, 0, 0], [2, 333, 667, 334], [3, 0, 100000, 100000]])
  assert.deepEqual([p.total, p.pago, p.falta, p.cheio, p.proxima.id], [106000, 5333, 100667, 109000, 2])
})
test('dívida particular só o dono vê', async () => {
  await como(A, `insert into fin_debts(title,full_amount) values('X',10)`)
  assert.deepEqual([(await como(A, 'select * from fin_debts')).length, (await como(B, 'select * from fin_debts')).length], [1, 0])
  await assert.rejects(como(null, 'select * from fin_debts'), /permission denied/)
  await assert.rejects(como(A, 'update fin_debts set paid_parts = 2'), /check constraint/)
})
test('orçamento: soma por categoria e respeita início e fim', () => {
  const b = (o = {}) => ({ id: 'b', title: 'x', category: 'Mercado', amount: 100, first_month: '2026-12-01', last_month: null, shared: false, ...o }), m = '2027-01-01'
  const o = orcamento({ cartoes: [], faturas: [], contas: [], banco: [], orcamentos: [b(), b({ amount: 50 }), b({ category: 'Casa', amount: 10, last_month: '2026-12-01' })], lancamentos: [{ id: '1', kind: 'entrada', amount: 500, month: m, category: 'x', shared: false }, { id: '2', kind: 'gasto', amount: 30, month: m, category: 'Mercado', shared: false }, { id: '3', kind: 'gasto', amount: 7, month: m, category: 'Casa', shared: false }] }, m, 'tudo')
  assert.deepEqual([o.orcado, o.gastou, o.sobra, o.categorias.map(c => [c.nome, c.orcado, c.gasto]), o.fora], [15000, 3700, 35000, [['Mercado', 15000, 3000]], [['Casa', 700]]])
})
test('orçamento: particular só o dono vê, e a base só o servidor grava', async () => {
  await como(A, `insert into fin_budget(title,category,amount,first_month) values('X','Casa',10,'2026-12-01')`)
  assert.deepEqual([(await como(A, 'select * from fin_budget')).length, (await como(B, 'select * from fin_budget')).length], [1, 0])
  await assert.rejects(como(null, 'select * from fin_budget'), /permission denied/)
  await assert.rejects(como(A, `update fin_budget set base_month='2026-11-01'`), /permission denied/)
})
test('orçamento: percentual das entradas vai para as dívidas na ordem do plano', () => {
  const x = (o = {}) => ({ title: 'x', position: 1, full_amount: 900, settle_amount: 30, parts: 1, paid_parts: 0, shared: false, created_at: '', ...o }), m = '2027-01-01'
  const d = { cartoes: [], faturas: [], contas: [], banco: [], orcamentos: [], parteDividas: [{ percent: '12.5' }], lancamentos: [{ id: '1', kind: 'entrada', amount: 1000, month: m, category: 'x', shared: false }],
    dividas: [x({ paid_parts: 1 }), x({ position: 2 }), x({ position: 3, settle_amount: null }), x({ position: 4, settle_amount: 60, parts: 3 }), x({ position: 5, settle_amount: 500 })] }
  const o = orcamento(d, m, 'tudo')
  assert.deepEqual([o.dividas.valor, o.orcado, o.sobra, o.dividas.destinos.map(y => [y.position, y.valor])], [12500, 12500, 87500, [[2, 3000], [4, 2000], [5, 7500]]])
  assert.equal(o.dividas.resto, 0)
  assert.deepEqual([orcamento(d, m, 'casa').orcado, orcamento(d, m, 'tudo', '2027-02-01').orcado], [0, 0])
})
test('percentual das dívidas: um por pessoa, e só ela vê', async () => {
  await como(A, 'insert into fin_debt_share(percent) values(10)')
  assert.deepEqual([(await como(A, 'select * from fin_debt_share')).length, (await como(B, 'select * from fin_debt_share')).length], [1, 0])
  await assert.rejects(como(A, 'insert into fin_debt_share(percent) values(20)'), /duplicate key/)
  await assert.rejects(como(null, 'select * from fin_debt_share'), /permission denied/)
})
test('débito sem loja: pede o lugar e aproveita a categoria já usada nele', () => {
  const l = (id, title, category, o = {}) => ({ id, title, category, kind: 'gasto', date: '2026-12-01', ...o })
  const d = { lancamentos: [l('1', 'DEBITO DE CARTAO', 'Outros'), l('2', 'Padaria Sol', 'Outros'), l('3', 'PADARIA SOL', 'Lazer'), l('4', 'Débito de Cartão', 'Outros')], banco: [{ entry_id: '1', title: 'DEBITO DE CARTAO' }, { entry_id: '2', title: 'DEBITO DE CARTAO' }] }
  assert.deepEqual(d.lancamentos.map(e => semLugar(d, e)), [true, false, false, false])
  assert.deepEqual([lugares(d).length, categoriaDoLugar(d, 'padaria sol'), categoriaDoLugar(d, 'Posto')], [2, 'Lazer', undefined])
})
test('crédito em cartão fora do Resumo não vira entrada', () => {
  const m = '2027-01-01', e = id => ({ id, kind: 'entrada', amount: 50, month: m, category: 'x', shared: false }), b = (entry_id, account) => ({ entry_id, kind: 'entrada', source: 'x', account, title: 'x' })
  const r = resumo({ cartoes: [], faturas: [], contas: [], lancamentos: [e('1'), e('2')], banco: [b('1', 'cartao'), b('2', 'conta')], ligado: { hidden: ['x'] } }, m, 'tudo')
  assert.deepEqual([r.entrou, r.oculto], [5000, 0])
})

test('tirar do orçamento guarda os meses passados', () => {
  assert.equal(tirarDe({ first_month: '2026-12-01' }, '2027-01-01'), '2026-12-01')
  assert.equal(tirarDe({ first_month: '2026-10-01' }, '2027-02-01'), '2027-01-01')
  assert.equal(tirarDe({ first_month: '2027-01-01' }, '2027-01-01'), null)
})

test('contas fixas do cartão: contam na fatura aberta até a cobrança chegar', () => {
  const jan = '2027-01-01', fev = '2027-02-01', c = { id: 'c', name: 'N', closing_day: 30, due_day: 5, shared: false }
  const e = (id, title, amount, date, month, o = {}) => ({ id, kind: 'gasto', title, amount, date, month, card_id: 'c', part: 1, parts: 1, category: 'Lazer', shared: false, ...o })
  const b = (id, title, amount, history, o = {}) => ({ id, title, amount, category: 'Lazer', first_month: '2026-12-01', last_month: null, shared: false, history, ...o }), h = (nome, valor) => ({ dia: '2026-10-05', nome, valor })
  const d = { cartoes: [c], faturas: [], contas: [], banco: [], lancamentos: [e('1', 'FILMES ONLINE SAO PAULO', 30, '2026-12-08', jan), e('2', 'TELEFONE X', 50, '2026-12-05', jan), e('3', 'TELEFONE X', 70, '2026-12-05', jan), e('4', 'BOLETO NET', 99, '2026-12-05', jan, { card_id: null }), e('5', 'MERCADO', 80, '2026-12-30', fev)],
    orcamentos: [b('f', 'Filmes', 31, [h('FILMES ONLINE BRA', 31)]), b('t1', 'Linha 1', 50, [h('TELEFONE X', 50)]), b('t2', 'Linha 2', 70, [h('TELEFONE X', 70)], { last_month: jan }), b('n', 'Net', 99, [h('BOLETO NET', 99)]), b('m', 'Mercado', 500, [])] }
  const ver = (x, m, dia = '2027-01-02') => fixasNoCartao(x, m, 'tudo', dia).map(y => [y.id, y.valor])
  assert.deepEqual([ver(d, jan), ver(d, fev), ver(d, fev, '2027-01-30')], [[], [['f', 3100], ['t1', 5000]], []])
  const o = orcamento(d, fev, 'tudo', jan, '2027-01-02')
  assert.deepEqual([o.gastou, o.previsto, o.categorias[0].gasto, o.sobra], [16100, 8100, 16100, -68000])
  const veio = { ...d, lancamentos: [...d.lancamentos, e('6', 'FILMES ONLINE SAO PAULO', 32, '2027-01-08', fev)] }
  assert.deepEqual([ver(veio, fev), orcamento(veio, fev, 'tudo', jan, '2027-01-02').gastou], [[['t1', 5000]], 16200])
})
