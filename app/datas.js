export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const data = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d) }
export const somar = (s, n) => { const d = data(s); d.setDate(d.getDate() + n); return iso(d) }
export const segunda = s => somar(s, -((data(s).getDay() + 6) % 7))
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
  const de = mes ? iso(new Date(d.getFullYear(), d.getMonth(), 1)) : segunda(dia)
  const ate = mes ? iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) : somar(de, 6)
  const dias = [], fim = somar(segunda(ate), 6)
  for (let x = segunda(de); x <= fim; x = somar(x, 1)) dias.push(x)
  return { de, ate, dias }
}
export function mover(visao, dia, n) {
  if (visao !== 'mes') return somar(dia, visao === 'dia' ? n : n * 7)
  const d = data(dia), ultimo = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return iso(new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), ultimo)))
}
