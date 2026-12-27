// Roda antes da tela aparecer, para não piscar na cor errada. A escolha vale para este aparelho.
(() => {
  const CORES = ['azul', 'verde', 'roxo', 'rosa', 'ambar'], MODOS = ['claro', 'escuro', 'auto'], noite = matchMedia('(prefers-color-scheme: dark)')
  const ler = (k, ops) => { try { const v = localStorage.getItem(k); return ops.includes(v) ? v : ops[0] } catch { return ops[0] } }
  const t = { cor: ler('tema-cor', CORES), modo: ler('tema-modo', MODOS) }
  const aplicar = () => {
    const r = document.documentElement
    r.dataset.cor = t.cor
    r.dataset.modo = t.modo === 'auto' ? (noite.matches ? 'escuro' : 'claro') : t.modo
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(r).getPropertyValue('--fundo').trim())
  }
  window.tema = { ...t, mudar(k, v) { t[k] = this[k] = v; try { localStorage.setItem('tema-' + k, v) } catch { /* vale só até fechar */ } aplicar() } }
  noite.addEventListener('change', aplicar)
  aplicar()
})()
