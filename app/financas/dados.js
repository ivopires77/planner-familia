// Mesma conta e mesma família do planner; aqui só entram as tabelas de finanças.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js'
import { hoje } from '../datas.js'
import { mesDe, somarMes } from './contas.js'
const ok = ({ data, error }) => { if (error) throw error; return data }
const TABELAS = { cartoes: 'fin_cards', contas: 'fin_bills', economias: 'fin_savings', limites: 'fin_limits', previsoes: 'fin_incomes', dividas: 'fin_debts', orcamentos: 'fin_budget', parteDividas: 'fin_debt_share', lancamentos: 'fin_entries' }

function real() {
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
  // O banco devolve no máximo 1000 linhas por vez.
  const todas = async (t, ...ordem) => {
    const r = []
    for (let i = 0; ; i += 1000) {
      const p = ok(await ordem.reduce((q, o) => q.order(o), sb.from(t).select('*')).range(i, i + 999))
      r.push(...p)
      if (p.length < 1000) return r
    }
  }
  return {
    demo: false,
    sessao: async () => ok(await sb.auth.getSession()).session?.user ?? null,
    aoMudar: f => sb.auth.onAuthStateChange((ev, s) => setTimeout(() => f(ev, s?.user ?? null))),
    entrar: async (email, password) => ok(await sb.auth.signInWithPassword({ email, password })),
    sair: async () => { const { error } = await sb.auth.signOut({ scope: 'local' }); if (error) throw error },
    carregar: async () => {
      const [pessoas, faturas, donos, banco, regras, ...l] = await Promise.all([sb.from('profiles').select('*').order('created_at').then(ok), todas('fin_invoices', 'card_id', 'month'), sb.from('fin_bank_owners').select('*').then(ok), todas('fin_bank', 'date', 'id'), todas('fin_rules', 'created_at', 'id'), ...Object.values(TABELAS).map(t => todas(t, 'created_at', 'id'))])
      return { pessoas, faturas, banco, regras, ligado: donos[0] ?? null, ...Object.fromEntries(Object.keys(TABELAS).map((k, i) => [k, l[i]])) }
    },
    criar: async (t, x) => ok(await sb.from(t).insert(x)),
    mudar: async (t, filtro, campos) => { if (!ok(await sb.from(t).update(campos).match(filtro).select()).length) throw new Error('Este item não existe mais. Atualize a tela.') },
    apagar: async (t, filtro) => ok(await sb.from(t).delete().match(filtro)),
    lancar: async ({ ids, title, category, shared, card_id, desvio, extra }) => ok(await sb.rpc('fin_launch', { ids, new_title: title, new_category: category, is_shared: shared, card: card_id, month_shift: desvio, is_extra: extra })),
    lancarVarios: async itens => ok(await sb.rpc('fin_launch_many', { items: itens })),
    // Muda vários lançamentos de uma vez; com a categoria, anota que a pessoa já respondeu.
    ajustar: async (ids, campos) => {
      for (let i = 0; i < ids.length; i += 100) {
        const l = ids.slice(i, i + 100)
        ok(await sb.from('fin_entries').update(campos).in('id', l))
        if (campos.category) ok(await sb.from('fin_bank').update({ answered: true }).in('entry_id', l))
      }
    },
    marcar: async (ids, x) => ok(await sb.from('fin_bank').update(x).in('id', ids)),
    ocultar: async (id, hidden) => ok(await sb.from('fin_bank_owners').update({ hidden }).eq('user_id', id)),
    banco: async (corpo = {}) => {
      const { data, error } = await sb.functions.invoke('banco', { body: corpo })
      if (error) throw new Error((await error.context?.json?.().catch(() => null))?.erro || 'Não consegui ler o banco agora')
      return data
    },
    sincronizar: async () => { const { data, error } = await sb.functions.invoke('agenda', { body: { acao: 'sincronizar' } }); if (error) throw error; return data },
  }
}

function demonstracao() {
  const m = mesDe(hoje()), dia = n => m.slice(0, 8) + String(n).padStart(2, '0')
  let eu = 'p1', n = 1, ligou = false, ocultos = []
  const x = o => ({ id: `d${n++}`, owner_id: 'p1', shared: true, created_at: String(n).padStart(4, '0'), ...o })
  const L = (kind, title, category, amount, d, o = {}) => x({ kind, title, category, amount, date: dia(d), month: m, card_id: null, bill_id: null, saving_id: null, group_id: null, part: 1, parts: 1, ...o })
  const nubo = x({ name: 'Cartão azul', closing_day: 28, due_day: 5, remind_days: 1 }), meu = x({ name: 'Meu cartão', closing_day: 3, due_day: 10, remind_days: null, shared: false })
  const luz = x({ title: 'Luz', category: 'Casa', amount: 210, due_day: 10, remind_days: 1, first_month: somarMes(m, -2), last_month: null })
  const viagem = x({ title: 'Viagem de férias', target: 6000, deadline: `${Number(m.slice(0, 4)) + 1}-07-01` })
  const b = {
    pessoas: [{ user_id: 'p1', name: 'Pessoa 1' }, { user_id: 'p2', name: 'Pessoa 2' }],
    fin_cards: [nubo, meu], fin_invoices: [], fin_rules: [], fin_savings: [viagem],
    fin_bills: [luz, x({ title: 'Escola', category: 'Escola', amount: 890, due_day: 5, remind_days: 1, first_month: somarMes(m, -2), last_month: null }), x({ title: 'Internet', category: 'Casa', amount: 119.9, due_day: 30, remind_days: 1, first_month: somarMes(m, -2), last_month: null })],
    fin_incomes: [x({ title: 'Salário', category: 'Salário', amount: 5200, due_day: 5, match: 'salario' }), x({ title: 'Aluguel da garagem', category: 'Extra', amount: 300, due_day: 28, match: 'garagem', shared: false })],
    fin_debts: [x({ title: 'Loja de móveis', position: 1, full_amount: 900, settle_amount: 600, parts: 3, paid_parts: 1, due_month: m, due_day: 20, how: '3 parcelas', status: 'Em dia', note: 'Pagar pelo aplicativo da loja.', shared: false }), x({ title: 'Empréstimo pequeno', position: 2, full_amount: 1500, settle_amount: 1100, parts: 1, paid_parts: 0, due_month: somarMes(m, 2), due_day: null, how: '', status: 'Oferta no aplicativo', note: '', shared: false }), x({ title: 'Banco antigo', position: 3, full_amount: 4000, settle_amount: null, parts: 1, paid_parts: 0, due_month: null, due_day: null, how: '', status: 'Sem oferta', note: '', shared: false })],
    fin_budget: [x({ title: 'Mercado do mês', category: 'Mercado', amount: 900, first_month: m, last_month: null, note: '', base_month: somarMes(m, -1), history: [{ dia: somarMes(m, -1).slice(0, 8) + '04', nome: 'MERCADO CENTRAL', valor: 520 }, { dia: somarMes(m, -1).slice(0, 8) + '18', nome: 'MERCADO CENTRAL', valor: 380 }], shared: false }), x({ title: 'Internet', category: 'Casa', amount: 119.9, first_month: m, last_month: null, note: '', base_month: null, history: [], shared: false }), x({ title: 'Sofá', category: 'Casa', amount: 150, first_month: m, last_month: somarMes(m, 1), note: '', base_month: null, history: [], shared: false })],
    fin_debt_share: [x({ percent: 10, shared: false })],
    fin_limits: [x({ category: 'Mercado', amount: 1200 }), x({ category: 'Lazer', amount: 250 })],
    fin_entries: [L('entrada', 'Salário', 'Salário', 5200, 5), L('entrada', 'Salário', 'Salário', 3100, 6, { owner_id: 'p2', shared: false }), L('gasto', 'Mercado do mês', 'Mercado', 640.35, 7), L('gasto', 'Feira', 'Mercado', 86.5, 14, { owner_id: 'p2' }),
      L('gasto', 'Luz', 'Casa', 204.77, 9, { bill_id: luz.id }), L('gasto', 'Pizza', 'Lazer', 98, 12, { card_id: nubo.id }), L('gasto', 'Cinema', 'Lazer', 180, 13), L('gasto', 'Presente surpresa', 'Outros', 150, 11, { shared: false, card_id: meu.id }), L('guardar', 'Viagem de férias', 'Economia', 400, 8, { saving_id: viagem.id }),
      ...[0, 1, 2, 3].map(i => L('gasto', 'Carrinho de bebê', 'Filhos', 225, 2, { card_id: nubo.id, group_id: 'g', part: i + 1, parts: 4, month: somarMes(m, i) }))],
  }
  const K = (title, category, amount, d, o = {}) => ({ id: `d${n++}`, owner_id: 'p1', account: 'cartao', kind: 'gasto', title, category, amount, date: dia(d), month: somarMes(m, 1), part: 1, parts: 1, purchase: null, ignored: false, reason: null, source: 'c1', source_name: 'Cartão azul 1', entry_id: null, ...o })
  b.fin_bank = [K('PADARIA DO BAIRRO', 'Lazer', 32.4, 20), K('POSTO AVENIDA', 'Transporte', 180, 18), K('CINEMA SHOPPING', 'Lazer', 180, 13, { account: 'conta', month: m }), K('Pix recebido', 'Outros', 250, 15, { account: 'conta', kind: 'entrada', month: m, reason: 'passagem' }), K('13 SALARIO', 'Salário', 2000, 18, { account: 'conta', kind: 'entrada', month: m }), K('BOLETO ESCOLA NATAÇÃO', 'Outros', 130, 19, { account: 'conta', month: m }), K('Compra no débito', 'Outros', 47.9, 17, { hour: '13:20', account: 'conta', month: m }), K('PADARIA*DO BAIRRO 22', 'Lazer', 18, 21, { source: 'c2', source_name: 'Banco B' }),
    ...[120, 80].map(v => K('PARCELA EMPRESTIMO', 'Outros', v, 20, { account: 'conta', month: m, ignored: true, reason: 'estorno', source_name: 'Banco B' })), K('PAGAMENTO DE FATURA', 'Outros', 323, 5, { account: 'conta', month: m, ignored: true, reason: 'fatura' }),
    ...[2, 3, 4].map(i => K('LOJA DE MOVEIS', 'Casa', 150, 9, { part: i, parts: 4, purchase: 'moveis', month: somarMes(m, i - 1) }))]
  const vejo = l => l.filter(i => i.shared || i.owner_id === eu), bate = f => i => Object.entries(f).every(([k, v]) => i[k] === v)
  return {
    demo: true, trocar: () => { eu = eu === 'p1' ? 'p2' : 'p1' }, sessao: async () => ({ id: eu }), aoMudar() {},
    carregar: async () => structuredClone({ pessoas: b.pessoas, faturas: b.fin_invoices, regras: b.fin_rules.filter(i => i.owner_id === eu), ligado: eu === 'p1' ? { synced_at: new Date().toISOString(), slot: 1, hidden: ocultos } : ligou ? { synced_at: new Date().toISOString(), slot: null } : null, banco: b.fin_bank.filter(i => i.owner_id === eu), ...Object.fromEntries(Object.entries(TABELAS).map(([k, t]) => [k, vejo(b[t])])) }),
    criar: async (t, l) => { for (const i of [l].flat()) {
      const pai = b.fin_bills.find(p => p.id === i.bill_id) ?? b.fin_savings.find(p => p.id === i.saving_id)
      b[t].push(x({ owner_id: eu, shared: false, card_id: null, bill_id: null, saving_id: null, group_id: null, part: 1, parts: 1, extra: false, ...i, ...pai && { shared: pai.shared } }))
    } },
    mudar: async (t, f, campos) => { for (const i of (t === 'fin_rules' ? b[t] : vejo(b[t])).filter(bate(f))) Object.assign(i, campos) },
    apagar: async (t, f) => { b[t] = b[t].filter(i => !bate(f)(i)); for (const k of b.fin_bank) if (k.entry_id && !b.fin_entries.some(e => e.id === k.entry_id)) Object.assign(k, { entry_id: null, ignored: true }) },
    lancar: async ({ ids, title, category, shared, card_id, desvio, extra }) => { const g = `g${n++}`; for (const k of b.fin_bank.filter(i => ids.includes(i.id))) {
      const e = x({ owner_id: eu, shared, kind: k.kind, title, category, amount: k.amount, date: k.date, extra: k.kind === 'entrada' && extra, month: k.account === 'cartao' ? k.month : somarMes(k.month, desvio), card_id: k.account === 'cartao' ? card_id : null, bill_id: null, saving_id: null, group_id: k.parts > 1 ? g : null, part: k.part, parts: k.parts })
      b.fin_entries.push(e); k.entry_id = e.id; k.ignored = false
    } },
    async lancarVarios(itens) { for (const i of itens) await this.lancar({ desvio: 0, ...i }); return itens.length },
    ajustar: async (ids, campos) => { for (const e of b.fin_entries) if (ids.includes(e.id)) Object.assign(e, campos); if (campos.category) for (const k of b.fin_bank) if (ids.includes(k.entry_id)) k.answered = true },
    marcar: async (ids, o) => { for (const k of b.fin_bank) if (ids.includes(k.id)) Object.assign(k, o) },
    ocultar: async (id, l) => { ocultos = l },
    banco: async ({ acao } = {}) => { if (acao && acao !== 'adicionar') ligou = acao === 'ligar'; return { conectado: acao !== 'desligar', novas: 0 } },
    sincronizar: async () => ({}),
  }
}
export const api = SUPABASE_URL ? real() : demonstracao()
