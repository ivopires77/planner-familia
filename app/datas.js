export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const data = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d) }
export const somar = (s, n) => { const d = data(s); d.setDate(d.getDate() + n); return iso(d) }
// A semana da família vai de domingo a sábado.
export const domingo = s => somar(s, -data(s).getDay())
export const hoje = () => iso(new Date())
export function idade(nasc, ref = hoje()) {
  const n = data(nasc), r = data(ref)
  let m = (r.getFullYear() - n.getFullYear()) * 12 + r.getMonth() - n.getMonth()
  if (r.getDate() < n.getDate()) m--
  if (m < 0) return ''
  const a = Math.floor(m / 12), x = m % 12
  const p = []
  if (a) p.push(`${a} ${a > 1 ? 'anos' : 'ano'}`)
  if (x || !a) p.push(`${x} ${x === 1 ? 'mês' : 'meses'}`)
  return p.join(' e ')
}
export function progresso(meta, tarefas) {
  if (meta.done) return 100
  if (meta.target_value) return Math.min(100, Math.round(meta.current_value / meta.target_value * 100))
  const t = tarefas.filter(x => x.goal_id === meta.id)
  return t.length ? Math.round(t.filter(x => x.done).length / t.length * 100) : 0
}
// Dias mostrados em cada visão. No mês, a grade completa as semanas das pontas.
export function periodo(visao, dia) {
  if (visao === 'dia') return { de: dia, ate: dia, dias: [dia] }
  const d = data(dia), mes = visao === 'mes'
  const de = mes ? iso(new Date(d.getFullYear(), d.getMonth(), 1)) : domingo(dia)
  const ate = mes ? iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) : somar(de, 6)
  const dias = [], fim = somar(domingo(ate), 6)
  for (let x = domingo(de); x <= fim; x = somar(x, 1)) dias.push(x)
  return { de, ate, dias }
}
export function mover(visao, dia, n) {
  if (visao !== 'mes') return somar(dia, visao === 'dia' ? n : n * 7)
  const d = data(dia), ultimo = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return iso(new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), ultimo)))
}
// Dias de uma tarefa que se repete. No mês, conta sempre do primeiro dia, para o 31 não virar 28 depois de fevereiro.
export function repeticoes(dia, cada, ate) {
  const r = [dia], passo = { dia: i => somar(dia, i), semana: i => somar(dia, i * 7), quinzena: i => somar(dia, i * 14), mes: i => mover('mes', dia, i) }[cada]
  for (let i = 1; passo && passo(i) <= ate; i++) r.push(passo(i))
  return r
}
export const ateSugerido = (dia, cada) => mover('mes', dia, { dia: 3, semana: 6, quinzena: 6, mes: 12 }[cada])
// Vaga fixa em que ainda não se escolheu o que fazer.
export const aEscolher = t => !!t.slot && t.title === t.slot
// ---------- metas da casa ----------
export const concluida = m => m.done || (!!m.target_value && Number(m.current_value) >= Number(m.target_value))
// Junta as metas por cômodo, na ordem em que foram criadas. O que já foi feito em anos anteriores sai da tela.
export function comodos(metas, ano) {
  const r = new Map()
  for (const m of metas) if (m.room && (m.year >= ano || !concluida(m))) r.set(m.room, [...r.get(m.room) ?? [], m])
  return [...r].map(([nome, itens]) => ({ nome, itens, feitas: itens.filter(concluida).length }))
}
// "Trocar as toalhas (2x na semana)" vira título e detalhe.
export const partes = t => { const p = t.match(/^(.+?)\s*\((.+)\)$/); return p ? [p[1], p[2]] : [t, ''] }
export const diasAte = (dia, ref = hoje()) => Math.round((data(dia) - data(ref)) / 864e5)
// O prazo mais comum entre as metas pendentes, para uma meta adiada não mudar o prazo da casa toda.
export function prazoGeral(metas) {
  const n = new Map(), falta = metas.filter(m => m.due && !concluida(m))
  for (const { due } of falta.length ? falta : metas.filter(m => m.due)) n.set(due, (n.get(due) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null
}
// Metas de um período da semana ou do mês; no período de hoje entram também as que ficaram para trás.
export function doPeriodo(metas, tipo, dia, ref = hoje()) {
  const { de, ate } = periodo(tipo, dia), l = metas.filter(m => !m.room && m.horizon === tipo)
  return { de, ate, itens: l.filter(m => m.due >= de && m.due <= ate), atrasadas: de <= ref && ref <= ate ? l.filter(m => m.due < de && !concluida(m)) : [] }
}
// Novo prazo sugerido: conta do prazo atual, ou de hoje se ele já passou.
export const adiar = (due, passo, ref = hoje()) => mover(passo, due && due > ref ? due : ref, 1)
// Itens de compra por cômodo, em ordem alfabética; os que não têm cômodo ficam por último.
export function porComodo(itens) {
  const r = new Map()
  for (const i of itens) r.set(i.room || '', [...r.get(i.room || '') ?? [], i])
  return [...r].sort(([a], [b]) => !a - !b || a.localeCompare(b, 'pt-BR', { numeric: true }))
}
// ---------- resumo ----------
// Separa os itens de um período: o que ficou para trás, o que vem de hoje em diante e o que já passou.
// Um evento de vários dias aparece em cada dia, mas conta uma vez só.
export function resumir(dias, ref = hoje()) {
  const pendente = x => x.tarefa ? !x.feita : !x.passou, unicos = l => new Set(l.map(x => x.id)).size
  const todos = dias.flatMap(({ d, itens }) => itens.map(x => ({ ...x, d }))), antes = todos.filter(x => x.d < ref), atrasada = x => x.tarefa && !x.feita
  return { total: unicos(todos), falta: unicos(todos.filter(pendente)), atrasadas: antes.filter(atrasada), passou: antes.filter(x => !atrasada(x)),
    frente: dias.filter(({ d, itens }) => d === ref || (d > ref && itens.length)) }
}
