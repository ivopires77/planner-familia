// Contas do app, sem tela nem banco, para poder testar. Valores sempre em centavos.
import { iso, data } from '../datas.js'
export const mesDe = s => s.slice(0, 7) + '-01'
export const somarMes = (m, n) => { const d = data(m); return iso(new Date(d.getFullYear(), d.getMonth() + n, 1)) }
const ultimoDia = m => { const d = data(m); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() }
export const vencimento = (m, dia) => m.slice(0, 8) + String(Math.min(dia, ultimoDia(m))).padStart(2, '0')
export const cent = v => Math.round(Number(v) * 100)

// Aceita "1.234,56", "1234,56", "1234.56" e "1.234".
export function lerValor(s) {
  let t = String(s ?? '').replace(/[R$\s]/g, '')
  if (t.includes(',')) t = t.replaceAll('.', '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replaceAll('.', '')
  if (!/^\d+(\.\d{1,2})?$/.test(t) || !Number(t)) throw new Error('Confira o valor. Exemplo: 1.234,56')
  return cent(t)
}
// Mês em que vence a fatura desta compra. No dia do fechamento já cai na próxima.
export function faturaDe(dia, cartao) {
  const m = mesDe(dia), fechou = Number(dia.slice(8)) >= Math.min(cartao.closing_day, ultimoDia(m))
  return somarMes(m, (fechou ? 1 : 0) + (cartao.due_day <= cartao.closing_day ? 1 : 0))
}
// Os centavos que sobram vão nas primeiras parcelas, e a soma dá sempre o total.
export function parcelar(total, n, de = 1) {
  const base = Math.floor(total / n), resto = total - base * n
  if (base < 1) throw new Error('O valor é pequeno demais para tantas parcelas')
  return Array.from({ length: n - de + 1 }, (_, i) => ({ part: de + i, valor: base + (de + i <= resto ? 1 : 0) }))
}
export const soma = l => l.reduce((t, x) => t + cent(x.amount), 0)
export const visto = (quem, x) => quem === 'tudo' || (quem === 'casa') === x.shared

export function resumo(d, m, quem) {
  const l = d.lancamentos.filter(x => x.month === m && visto(quem, x)), de = k => soma(l.filter(x => x.kind === k))
  const entrou = de('entrada'), gastou = de('gasto'), guardou = de('guardar'), cat = {}
  for (const x of l) if (x.kind === 'gasto') cat[x.category] = (cat[x.category] ?? 0) + cent(x.amount)
  const falta = contasDoMes(d, m, quem).filter(c => c.tipo === 'conta' && !c.pago).reduce((t, c) => t + c.valor, 0)
  return { lista: l, entrou, gastou, guardou, sobrou: entrou - gastou - guardou, falta, categorias: Object.entries(cat).sort((a, b) => b[1] - a[1]) }
}
export const fatura = (d, cartao, m) => soma(d.lancamentos.filter(x => x.card_id === cartao && x.month === m))
export function contasDoMes(d, m, quem = 'tudo') {
  const contas = d.contas.filter(b => visto(quem, b) && b.first_month <= m && (!b.last_month || m <= b.last_month)).map(b => {
    const pago = d.lancamentos.find(x => x.bill_id === b.id && x.month === m)
    return { tipo: 'conta', id: b.id, shared: b.shared, nome: b.title, valor: pago ? cent(pago.amount) : cent(b.amount), vence: vencimento(m, b.due_day), pago: !!pago, pagamento: pago?.id }
  })
  const faturas = d.cartoes.filter(c => visto(quem, c)).map(c => ({ tipo: 'fatura', id: c.id, shared: c.shared, nome: `Fatura ${c.name}`, valor: fatura(d, c.id, m), vence: vencimento(m, c.due_day), pago: d.faturas.some(f => f.card_id === c.id && f.month === m) }))
  return [...contas, ...faturas.filter(f => f.valor || f.pago)].sort((a, b) => a.vence.localeCompare(b.vence) || a.nome.localeCompare(b.nome))
}
// O limite da casa soma os gastos da casa; o meu soma só os meus particulares.
export const usoDoLimite = (d, l, m) => soma(d.lancamentos.filter(x => x.kind === 'gasto' && x.month === m && x.category === l.category && x.shared === l.shared && (l.shared || x.owner_id === l.owner_id)))
export const guardado = (d, id) => soma(d.lancamentos.filter(x => x.saving_id === id))

// ---------- vindo do banco ----------
// Uma linha por compra: as parcelas da mesma compra andam juntas.
export function grupos(banco) {
  const g = new Map()
  for (const x of banco) if (!x.ignored && !x.entry_id) { const k = x.purchase ?? x.id; g.has(k) ? g.get(k).push(x) : g.set(k, [x]) }
  return [...g.values()].map(l => { l.sort((a, b) => a.part - b.part); return { ...l[0], ids: l.map(x => x.id), quantas: l.length } }).sort((a, b) => b.date.localeCompare(a.date))
}
export const parecido = (d, x) => d.lancamentos.find(l => l.kind === x.kind && cent(l.amount) === cent(x.amount) && l.part === x.part && !d.banco.some(b => b.entry_id === l.id)
  && (l.bill_id ? l.month === x.month : Math.abs(data(l.date) - data(x.date)) <= 4 * 864e5 + 36e5))
// Aprende com a última vez que a pessoa lançou algo com o mesmo nome no banco.
export function sugestao(d, x) {
  const antes = d.banco.filter(b => b.entry_id && b.title.toLowerCase() === x.title.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date))[0]
  const l = antes && d.lancamentos.find(e => e.id === antes.entry_id)
  return l ? { title: l.title, category: l.category, shared: l.shared, card_id: l.card_id } : { title: x.title, category: x.category, shared: false, card_id: null }
}
