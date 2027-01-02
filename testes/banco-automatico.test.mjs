import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, criarBanco } from './banco.mjs'
import { traduzir, conciliar, textoAviso, montarOrcamento, letras } from '../supabase/functions/banco/nucleo.js'
import { planejar, duvidas, doMesmoNome, criadas } from '../app/financas/contas.js'
const b = (id, title, o = {}) => ({ id, title, kind: 'gasto', category: 'Outros', account: 'conta', source: 'c', source_name: 'Conta', amount: 10, date: '2026-12-10', month: '2026-12-01', part: 1, parts: 1, purchase: null, ignored: false, entry_id: null, ...o })
const e = (id, title, o = {}) => ({ id, title, kind: 'gasto', category: 'Outros', amount: 10, date: '2026-12-10', month: '2026-12-01', part: 1, parts: 1, group_id: null, bill_id: null, shared: false, ...o })
const d = o => ({ regras: [], cartoes: [], banco: [], lancamentos: [], ligado: { hidden: [] }, ...o })

test('lança tudo sozinho, menos ignorado e cartão desconhecido', () => {
  const p = planejar(d({ cartoes: [{ id: 'k1', name: 'Azulzinho' }, { id: 'k2', name: 'Outro' }], banco: [b('1', 'PADARIA'), b('2', 'PIX', { ignored: true }), b('3', 'LOJA', { account: 'cartao', source: 'x', source_name: 'AZULZINHO VISA' }), b('4', 'LOJA', { account: 'cartao', source: 'y', source_name: 'BANCO Z' })] }))
  assert.deepEqual(p.lancar.map(x => [x.ids[0], x.card_id]).sort(), [['1', null], ['3', 'k1']])
})
test('o que já foi lançado à mão é ligado, e cada um só uma vez', () => {
  const p = planejar(d({ banco: [b('1', 'FEIRA'), b('2', 'FEIRA')], lancamentos: [e('m', 'Feira')] }))
  assert.deepEqual([p.ligar.length, p.ligar[0].entry_id, p.lancar.length], [1, 'm', 1])
  const parc = i => ({ part: i, parts: 3, purchase: 'p' })
  const q = planejar(d({ banco: [1, 2, 3].map(i => b('b' + i, 'SOFA', parc(i))), lancamentos: [1, 2].map(i => e('m' + i, 'Sofá', { part: i, parts: 3, group_id: 'g' })) }))
  assert.deepEqual([q.ligar.map(x => x.entry_id), q.lancar.map(x => x.ids)], [['m1', 'm2'], [['b3']]])
})
test('pergunta uma vez por nome, e não repete depois da resposta', () => {
  const x = d({ banco: [b('1', 'LOJA AZUL 1', { entry_id: 'a' }), b('2', 'LOJA AZUL 2', { entry_id: 'b' }), b('3', 'Compra no débito', { entry_id: 'c' }), b('4', 'Compra no débito', { entry_id: 'd' }), b('5', 'MERCADO', { entry_id: 'm' })],
    lancamentos: [e('a', 'x'), e('b', 'x'), e('c', 'x'), e('d', 'x'), e('m', 'x', { category: 'Mercado' })] })
  assert.deepEqual(duvidas(x).map(q => [q.lista.length, q.vago]), [[2, false], [1, true], [1, true]])
  assert.deepEqual(doMesmoNome(x, x.lancamentos[0]).map(l => l.id), ['a', 'b'])
  assert.deepEqual(doMesmoNome(x, x.lancamentos[2]).map(l => l.id), ['c'])
  x.banco[0].answered = true
  assert.equal(duvidas(x).length, 2)
  assert.equal(duvidas({ ...x, ligado: { hidden: ['c'] } }).length, 0)
})
test('salário vindo de conta própria é renda, e o que estava fora volta', () => {
  const t = (description, category = 'Same person transfer') => traduzir({ tipo: 'BANK', transacoes: [{ id: 's', accountId: 'k', description, category, amount: 10, type: 'CREDIT', status: 'POSTED', date: '2026-12-10' }] }, '2026-12-01')[0]
  const r = t('RECEBIMENTO SALARIO')
  assert.deepEqual([r.reason, r.ignored, r.category, t('FULANO').reason], [null, false, 'Salário', 'propria'])
  const g = { ...r, id: 'g', entry_id: null, reason: 'propria', ignored: true }
  assert.equal(conciliar([g], [r]).mudar[0].ignored, false)
  assert.deepEqual(conciliar([{ ...g, reason: null }], [r]).mudar, []) // ignorado pela pessoa continua
})

test('categoria criada aparece só no tipo em que é usada', () => {
  const x = d({ contas: [{ category: 'Casa' }], limites: [], previsoes: [{ category: 'Aluguel' }], lancamentos: [e('a', 'x', { category: 'Dízimo' }), e('b', 'x', { category: 'Dízimo' }), e('c', 'x', { kind: 'entrada', category: 'Bico' }), e('d', 'x', { kind: 'guardar', category: 'Economia' })] })
  assert.deepEqual([criadas(x, 'gasto'), criadas(x, 'entrada')], [['Casa', 'Dízimo'], ['Aluguel', 'Bico']])
})

let como
before(async () => { como = await criarBanco(); await como(A, `select create_household('F','A')`); await como(B, `select join_household($1,'B')`, [(await como(A, 'select invite_code from households'))[0].invite_code]) })
after(() => como.fechar())
test('servidor: lança vários, pula o que já foi, e só o dono consegue', async () => {
  const l = (await como.servidor(`insert into fin_bank(owner_id,bank_id,account,kind,title,category,amount,date,month,ignored) values ${[1, 2, 3].map(i => `('${A}','${i}','conta','gasto','X','Casa',10,'2026-12-02','2026-12-01',${i === 3})`)} returning id`)).map(x => x.id)
  const itens = JSON.stringify(l.map(id => ({ ids: [id], title: 'X', category: 'Casa', shared: false, extra: false, card_id: null }))), lancar = u => como(u, 'select fin_launch_many($1::jsonb) n', [itens]).then(r => r[0].n)
  assert.equal(await lancar(B), 0)
  assert.equal(await lancar(A), 2)
  assert.equal(await lancar(A), 0)
  await assert.rejects(como(null, `select fin_launch_many('[]')`), /permission denied/)
  await como(A, 'delete from fin_entries')
  assert.equal(await lancar(A), 0) // apagado fica ignorado
  await como(A, 'update fin_bank set answered = true')
  await assert.rejects(como(A, `update fin_bank set reason = null`), /permission denied/)
})
test('texto do aviso: junta parcelas, pula ignorado e antigo', () => {
  const n = (title, o) => ({ title, kind: 'gasto', amount: 12.5, date: '2026-12-10', part: 1, parts: 1, purchase: null, ignored: false, ...o }), t = l => textoAviso(l, '2026-12-12')
  assert.equal(t([n('A', { ignored: true }), n('B', { date: '2026-11-01' })]), null)
  assert.match(t([n('PADARIA')]).body, /^PADARIA: − R\$\s12,50$/)
  assert.equal(t([n('PIX', { kind: 'entrada' })]).title, 'Dinheiro entrou')
  assert.deepEqual([1, 2, 3].map(i => n('SOFA', { part: i, parts: 3, purchase: 'p' })).length && t([1, 2, 3].map(i => n('SOFA', { part: i, parts: 3, purchase: 'p' }))).title, 'Gasto novo')
  const v = t(['A', 'B', 'C', 'D', 'E'].map(x => n(x)))
  assert.deepEqual([v.title, v.body.split('\n').at(-1)], ['5 movimentações novas', 'e mais 2'])
})
test('avisos: aparelhos e chaves são só do servidor', async () => {
  for (const u of [A, B, null]) for (const q of ['select * from push_subs', 'select * from server_keys']) await assert.rejects(como(u, q), /permission denied/)
  await assert.rejects(como.servidor(`insert into push_subs values ('https://exemplo.com/x','${A}','k','a')`), /check constraint/)
  await como.servidor(`insert into push_subs values ('https://web.push.apple.com/x','${A}','k','a')`)
})
test('orçamento pelo banco: junta por lugar, usa a categoria da pessoa e pula o que acabou', () => {
  const mes = '2026-11-01', x = (title, amount, o = {}) => ({ title, amount, kind: 'gasto', category: 'Outros', month: mes, date: '2026-11-05', part: 1, parts: 1, purchase: null, ignored: false, reason: null, source: 'c', ...o })
  const l = montarOrcamento([x('LOJA 1', 10.1), x('Loja 2', 20.2), x('PIX', 9, { ignored: true }), x('IDA', 3, { reason: 'passagem' }), x('TROCA', 9), x('TROCA', 9, { kind: 'entrada', account: 'cartao' }), x('SICLANO', 9, { source: 'fora' }), x('OUTRO MES', 9, { month: '2026-12-01' }), x('RENDA', 9, { kind: 'entrada' }), x('SOFA', 5, { part: 2, parts: 4, purchase: 's' }), x('PNEU', 5, { part: 3, parts: 3, purchase: 'p' })],
    { mes, inicio: '2026-12-01', fora: ['fora'], aprendidas: new Map([[letras('LOJA'), { title: 'Lojinha', category: 'Casa' }]]) })
  assert.deepEqual(l.map(i => [i.title, i.category, i.amount, i.last_month, i.history.length]), [['Lojinha', 'Casa', 30.3, null, 2], ['SOFA', 'Outros', 5, '2027-01-01', 1], ['IDA', 'Outros', 3, null, 1]])
})
test('hora da compra: só a da conta, no horário de São Paulo', () => {
  const h = (date, tipo = 'BANK') => traduzir({ tipo, transacoes: [{ id: 'h', accountId: 'k', description: 'DEBITO DE CARTAO', amount: -10, type: 'DEBIT', status: 'POSTED', date }] }, '2026-12-01')[0].hour
  assert.deepEqual([h('2026-12-21T01:13:20.000Z'), h('2026-12-21T03:05:00.000Z'), h('2026-12-21T00:00:00.000Z'), h('2026-12-21T13:00:00.000Z', 'CREDIT')], ['22:13', '00:05', null, null])
})
