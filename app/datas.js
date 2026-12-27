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
