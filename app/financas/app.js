import { api } from './dados.js'
import { data, hoje } from '../datas.js'
import { pedirTranca, vigiarTranca, aoSairDaConta, ligarTranca, desligarTranca, cartaoTranca } from '../tranca.js'
import { mesDe, somarMes, cent, lerValor, faturaDe, parcelar, soma, visto, resumo, fatura, vencimento, contasDoMes, usoDoLimite, guardado, grupos, parecido, sugestao, cartaoDe, planejar, planoDeDividas, orcamento, doMesmoNome, duvidas, criadas, semLoja, origem, semLugar, noOrcamento, tirarDe, lugares, categoriaDoLugar, pedaco, chave, jaLancados } from './contas.js'

const $ = (s, r = document) => r.querySelector(s)
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const fmt = (s, o) => data(s).toLocaleDateString('pt-BR', o)
const rs = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const paraCampo = v => (cent(v) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
const nomeMes = (m, o = { month: 'long' }) => fmt(m, o)
const CORES = { azul: ['Azul', '#3450b2'], verde: ['Verde', '#2f6b4f'], roxo: ['Roxo', '#6b45b0'], rosa: ['Rosa', '#ad376c'], ambar: ['Âmbar', '#d9962b'] }
const GASTOS = ['Mercado', 'Casa', 'Filhos', 'Escola', 'Saúde', 'Transporte', 'Lazer', 'Roupas', 'Outros'], ENTRADAS = ['Salário', 'Extra', 'Outros']
// As categorias criadas pela pessoa são as que já estão em uso em algum lugar.
const categoriasDe = kind => { const base = kind === 'entrada' ? ENTRADAS : GASTOS; return [...base, ...criadas(E, kind).filter(c => !base.includes(c))] }
const tema = window.tema, app = $('#app'), janela = $('#janela')
const E = { eu: null, aba: 'resumo', mes: mesDe(hoje()), quem: 'tudo', filtro: '', avisos: false, pessoas: [], cartoes: [], contas: [], economias: [], limites: [], previsoes: [], dividas: [], orcamentos: [], parteDividas: [], lancamentos: [], faturas: [], banco: [], regras: [], ligado: null, puladas: new Set(), abertas: new Set(), abriu: false, tirado: null }

let relogio
function avisar(m, erro) {
  const dentro = erro && janela.open && $('.erro-form', janela)
  if (dentro) { dentro.textContent = m; dentro.hidden = false; dentro.scrollIntoView({ block: 'center' }); return }
  const a = $('#aviso'); a.textContent = m; a.className = erro ? 'on erro' : 'on'
  clearTimeout(relogio); relogio = setTimeout(() => { a.className = '' }, erro ? 6000 : 3000)
}
const TRADUZ = [[/Invalid login credentials/i, 'E-mail ou senha incorretos'], [/Email not confirmed/i, 'Confirme seu e-mail pelo link que enviamos'], [/rate limit/i, 'Muitas tentativas. Espere um pouco e tente de novo.'],
  [/Failed to fetch|Load failed|NetworkError/i, 'Sem conexão com a internet'], [/fin_limite/, 'Já existe um limite para esta categoria'], [/fin_entries_bill_id_month/, 'Esta conta já foi paga neste mês'], [/row-level security/i, 'Só quem criou pode deixar de dividir este item']]
const erro = e => { console.error(e); avisar(TRADUZ.find(([r]) => r.test(e.message))?.[1] ?? e.message, true) }

let lancando = false
// Tudo o que vem do banco é lançado sozinho. Devolve quantos lançamentos entraram agora.
async function lancarSozinho() {
  const p = E.ligado && !lancando ? planejar(E) : { ligar: [], lancar: [] }
  if (!p.ligar.length && !p.lancar.length) return 0
  lancando = true
  try {
    for (const l of p.ligar) await api.marcar([l.id], { entry_id: l.entry_id })
    const n = p.lancar.length ? await api.lancarVarios(p.lancar) : 0
    Object.assign(E, await api.carregar())
    if (p.lancar.some(x => x.card_id)) sincronizar()
    return n
  } catch (e) { erro(e); return 0 } finally { lancando = false }
}
async function recarregar() {
  Object.assign(E, await api.carregar())
  const n = await lancarSozinho()
  E.pessoas.length ? desenhar() : telaSemFamilia()
  return n
}
let espera
function sincronizar() {
  clearTimeout(espera)
  espera = setTimeout(() => api.sincronizar().then(r => { if (r?.erro) avisar(r.erro, true) }).catch(() => avisar('Salvo aqui, mas a agenda não atualizou', true)), 800)
}

// ---------- telas ----------
const icone = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${{
  resumo: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9.5h11V10M10 19.5V14h4v5.5"/>', dividas: '<path d="M5 21V4M5 5h13l-2.5 4L18 13H5"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', banco: '<path d="M4 10l8-5 8 5zM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16"/>', ir: '<path d="M9 6l6 6-6 6"/>', volta: '<path d="M15 6l-6 6 6 6"/>',
  Mercado: '<path d="M3 5h2.5l2 10h9.5l2-7H6.5"/><circle cx="9" cy="19" r="1.2"/><circle cx="16" cy="19" r="1.2"/>', Casa: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9.5h11V10"/>', Transporte: '<path d="M5 16v-4l2-5h10l2 5v4zM5 12h14M7 16v2M17 16v2"/>', Saúde: '<path d="M12 20s-7.5-4.5-7.5-10A4 4 0 0 1 12 7.5 4 4 0 0 1 19.5 10c0 5.5-7.5 10-7.5 10z"/>', Lazer: '<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5v7l5.5-3.5z"/>', Estudos: '<path d="M12 6.5C10 5 7 5 4 5.5v13c3-.5 6-.5 8 1 2-1.5 5-1.5 8-1v-13c-3-.5-6-.5-8 1zM12 6.5v13"/>', Roupas: '<path d="M9 4 4 7l2 4 2-1v10h8V10l2 1 2-4-5-3a3 3 0 0 1-6 0z"/>', Filhos: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.5-4 3.5-6 7-6s6.5 2 7 6"/>', geral: '<path d="M4 4h8l8 8-8 8-8-8z"/><path d="M8.5 8.5h.01"/>', orcamento: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>', analitico: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', contas: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8h5M9.5 12h5"/>', cartoes: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
  planos: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".6"/>', mais: '<path d="M12 5v14M5 12h14"/>', entrada: '<path d="M12 4v14M6 12l6 6 6-6"/>', gasto: '<path d="M12 20V6M6 12l6-6 6 6"/>',
  ajustes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
}[k]}</svg>`
const FILHAS = { contas: 'Contas a pagar', cartoes: 'Cartões', planos: 'Limites e economias', conferir: 'Do banco', ajustes: 'Ajustes' }
const topo = (titulo, sub) => `<header class="${FILHAS[E.aba] ? 'filha' : ''}">${FILHAS[E.aba] ? `<button data-a="aba" data-v="menu" aria-label="Voltar para Mais">${icone('volta')}</button>` : ''}<div><h1>${titulo}</h1><p>${sub}</p></div></header>`
const ICONES = { Escola: 'Estudos', Streaming: 'Lazer', 'Salário': 'entrada', Extra: 'entrada' }
const selo = c => `<span class="selo">${icone(['Mercado', 'Casa', 'Transporte', 'Saúde', 'Lazer', 'Estudos', 'Roupas', 'Filhos'].includes(c) ? c : ICONES[c] ?? 'geral')}</span>`
const seg = (a, k, ops, v) => `<div class="seg" role="group">${Object.entries(ops).map(([i, n]) => `<button data-a="${a}" data-k="${k}" data-v="${i}" aria-pressed="${v === i}">${n}</button>`).join('')}</div>`
const barraMes = () => `<div class="barra-topo">${seg('ver', 'quem', { tudo: 'Tudo', meu: 'Só meu', casa: 'Da casa' }, E.quem)}<div class="setas"><button data-a="mes" data-v="-1" aria-label="Mês anterior">‹</button><button data-a="mes" data-v="1" aria-label="Próximo mês">›</button></div></div>`
const dono = x => x.shared ? '<span class="etiqueta">Da casa</span>' : 'Só você vê'
const medida = (nome, valor, max, texto) => `<div class="medida"><div class="linha"><span>${esc(nome)}</span><strong>${texto}</strong></div><span class="barra"><i class="${valor > max ? 'passou' : ''}" style="width:${max ? Math.max(0, Math.min(100, valor / max * 100)) : 0}%"></i></span></div>`
const nomeCartao = id => E.cartoes.find(c => c.id === id)?.name ?? 'Cartão'

function desenhar() {
  const aba = (k, n) => `<button data-a="aba" data-v="${k}" ${k === (FILHAS[E.aba] ? 'menu' : E.aba) ? 'aria-current="page"' : ''}>${icone(k)}<span>${n}</span></button>`
  app.innerHTML = `${api.demo ? `<div class="demo">Demonstração · vendo como <b>${esc(E.pessoas.find(p => p.user_id === E.eu.id).name)}</b> <button data-a="trocar">Trocar pessoa</button></div>` : ''}
    <main>${{ resumo: telaResumo, analitico: telaAnalitico, orcamento: telaOrcamento, contas: telaContas, cartoes: telaCartoes, planos: telaPlanos, dividas: telaDividas, menu: telaMenu, conferir: telaConferir, ajustes: telaAjustes }[E.aba]()}</main>
    <nav>${aba('resumo', 'Início')}${aba('orcamento', 'Orçamento')}${aba('analitico', 'Extrato')}${aba('dividas', 'Dívidas')}${aba('menu', 'Mais')}<button class="mais" data-a="criar" aria-label="Adicionar">${icone('mais')}</button></nav>`
}
function linhaLancamento(x, rapido) {
  const volta = x.kind === 'entrada' || x.amount < 0 // retirada da economia volta para o mês
  const falta = semLugar(E, x), b = origem(E, x), hora = b?.hour && semLoja(b) && `às ${b.hour}`
  const detalhe = [fmt(x.date, { day: 'numeric', month: 'short' }), hora, x.category, x.card_id && nomeCartao(x.card_id), x.parts > 1 && `${x.part} de ${x.parts}`, x.extra && 'Eventual'].filter(Boolean).map(esc).join(' · ')
  return `<li class="item"><button class="corpo" data-a="${rapido && x.kind !== 'guardar' ? 'rapido' : 'editar'}" data-t="lancamento" data-id="${x.id}"><b>${falta ? 'Débito: onde foi?' : esc(x.title)}</b><small>${detalhe} · ${dono(x)}</small></button><span class="valor ${volta ? 'mais-dinheiro' : ''}">${volta ? '+' : '−'} ${rs(Math.abs(cent(x.amount)))}</span>${rapido && x.kind !== 'guardar' ? `<button class="mais-opcoes" data-a="rapido" data-id="${x.id}" aria-label="Categoria ou ocultar: ${esc(x.title)}">⋯</button>` : ''}</li>`
}
const botaoLer = () => `<button class="largo atualizar" data-a="atualizar">Atualizar${E.ligado?.synced_at ? `<small>${lidoEm(E.ligado.synced_at)}</small>` : ''}</button>`
const porCategoria = (l, kind, total) => l.map(([c, v]) => `<button class="corpo meta" data-a="detalhe" data-v="${kind}:${esc(c)}" aria-label="Ver lançamentos de ${esc(c)}">${medida(c, v, total, rs(v))}</button>`).join('')
const verTudo = (aba, n) => `<button class="ver-tudo" data-a="aba" data-v="${aba}">${n}${icone('ir')}</button>`
const aoLado = (rotulo, v, extra = '') => `<div class="${extra}"><dt>${rotulo}</dt><dd>${rs(v)}</dd></div>`
const temPlano = o => E.mes >= mesDe(hoje()) && (o.itens.length || o.dividas.valor)
// A conta do mês: o que entra, menos o orçado e o que vai para as dívidas.
function cartaoSaldo(o, real) {
  const plano = temPlano(o), v = plano ? o.sobra : real.sobrou, aberto = E.mes >= mesDe(hoje())
  const frase = plano ? v < 0 ? 'Falta pelo orçamento' : 'Sobra pelo orçamento' : v < 0 ? aberto ? 'Deve faltar no mês' : 'Faltou no mês' : aberto ? 'Deve sobrar no mês' : 'Sobrou no mês'
  const gastos = o.orcado - o.dividas.valor
  return `<section class="saldo"><small>${frase}</small><strong>${rs(v)}</strong><dl>${aoLado('Entradas', o.entradas)}${plano ? `${aoLado('Gastos', gastos)}${aoLado('Dívidas', o.dividas.valor)}` : `${aoLado('Gastos', real.gastou)}${aoLado('Guardado', real.guardou)}`}</dl>
    ${plano && gastos ? `<div class="andamento"><span class="barra"><i style="width:${Math.min(100, Math.max(0, o.gastou / gastos * 100))}%"></i></span><small>Já gasto ${rs(o.gastou)}, ${o.gastou > gastos ? `${rs(o.gastou - gastos)} acima do orçado` : `ainda cabem ${rs(gastos - o.gastou)}`}</small></div>` : ''}</section>`
}
// Data no lado esquerdo: dia e mês, ou mês e ano quando não há dia certo.
const dataDivida = x => { const m = x.due_month && nomeMes(x.due_month, { month: 'short' }).replace('.', '')
  return `<span class="data">${!m ? '<b>–</b>sem data' : x.due_day ? `<b>${vencimento(x.due_month, x.due_day).slice(8)}</b>${m}` : `<b>${m}</b>${x.due_month.slice(0, 4)}`}</span>` }
const linhaDivida = x => `<li class="item"><button class="corpo com-data" data-a="editar" data-t="divida" data-id="${x.id}">${dataDivida(x)}<span><b>${esc(x.title)}</b><small>${[x.parts > 1 && `parcela ${x.paid_parts + 1} de ${x.parts}`, x.status].filter(Boolean).map(esc).concat(x.shared ? dono(x) : []).join(' · ')}</small></span></button><span class="valor">${x.settle_amount == null ? '<small>a negociar</small>' : rs(x.proxima)}</span></li>`
function telaResumo() {
  const agora = mesDe(hoje()), r = resumo(E, E.mes, E.quem, agora), o = orcamento(E, E.mes, E.quem, agora), plano = temPlano(o)
  const abertas = planoDeDividas(E, E.quem).lista.filter(x => !x.quitada), contas = contasDoMes(E, E.mes, E.quem).filter(c => !c.pago)
  const orcado = new Map(plano ? o.categorias.map(c => [c.nome, c.orcado]) : []), gasto = new Map(r.categorias)
  const cats = [...new Set([...gasto.keys(), ...orcado.keys()])].map(c => [c, gasto.get(c) ?? 0, orcado.get(c) ?? 0]).sort((a, b) => Math.max(b[1], b[2]) - Math.max(a[1], a[2]))
  const linhaCat = ([c, g, v]) => `<button class="corpo meta com-selo" ${g ? `data-a="detalhe" data-v="gasto:${esc(c)}"` : 'data-a="aba" data-v="orcamento"'}>${selo(c)}${plano && !v ? `<div class="medida"><div class="linha"><span>${esc(c)}</span><strong>${rs(g)}</strong></div><small>Sem orçamento</small></div>` : medida(c, g, v || r.gastou, v ? `${rs(g)} <small>de ${rs(v)}</small>` : rs(g))}</button>`
  const detalhes = [plano && `Pelo que já foi lançado, ${r.sobrou < 0 ? 'faltam' : 'sobram'} <b>${rs(Math.abs(r.sobrou))}</b>.`, r.guardou && plano && `Guardado no mês: ${rs(r.guardou)}.`, r.previsto && `A conta inclui ${rs(r.previsto)} de entradas previstas, que ainda não chegaram.`, r.eventual && `${rs(r.eventual)} do que entrou é eventual.`,
    r.falta && `Ainda há ${rs(r.falta)} em contas a pagar.`, r.oculto && `${rs(r.oculto)} em gastos ocultos estão fora desta conta.`].filter(Boolean)
  return `${topo(nomeMes(E.mes, { month: 'long', year: 'numeric' }), { tudo: 'O seu e o da casa', meu: 'Só o que é particular seu', casa: 'O que os dois dividem' }[E.quem])}${barraMes()}
    ${avisoBanco()}${cartaoSaldo(o, r)}
    ${detalhes.length ? `<details class="ocultos entenda"><summary>Entenda esta conta</summary>${detalhes.map(t => `<p class="nota">${t}</p>`).join('')}</details>` : ''}<div class="duas"><div>
    ${abertas.length ? `<section class="cartao"><h2><span>Próximas quitações</span>${verTudo('dividas', 'Ver plano')}</h2><ul>${abertas.slice(0, 3).map(linhaDivida).join('')}</ul></section>` : ''}
    ${contas.length ? `<section class="cartao"><h2><span>Contas a pagar</span>${verTudo('contas', 'Ver todas')}</h2><ul>${contas.slice(0, 3).map(linhaConta).join('')}</ul></section>` : ''}
    <section class="cartao"><h2><span>Entradas</span><span>${rs(r.entrou + r.previsto)}</span></h2><ul>
      ${r.entradas.map(([c, v]) => `<li class="item"><button class="corpo" data-a="detalhe" data-v="entrada:${esc(c)}"><b>${esc(c)}</b><small>Já entrou</small></button><span class="valor mais-dinheiro">${rs(v)}</span></li>`).join('')}
      ${r.previstas.map(p => `<li class="item"><button class="corpo" data-a="editar" data-t="prevista" data-id="${p.id}"><b>${esc(p.title)}</b><small>Previsto para o dia ${Number(p.dia.slice(8))} · ${dono(p)}</small></button><span class="valor">${rs(p.valor)}</span></li>`).join('')}</ul>
      ${r.entradas.length || r.previstas.length ? '' : '<p class="vazio">Nenhuma entrada neste mês.</p>'}<button class="largo" data-a="nova" data-v="prevista">+ Entrada de todo mês</button></section></div>
    <section class="cartao"><h2><span>Gastos por categoria</span>${plano ? verTudo('orcamento', 'Orçamento') : `<span>${rs(r.gastou)}</span>`}</h2>${cats.map(linhaCat).join('') || '<p class="vazio">Nenhum gasto neste mês.</p>'}</section></div>
    ${botaoLer()}`
}
// Lançamento por lançamento, com filtro por categoria.
function telaAnalitico() {
  const r = resumo(E, E.mes, E.quem, mesDe(hoje())), tipos = { gasto: 'Gastos', entrada: 'Entradas', guardar: 'Economias' }, [kind, cat] = E.filtro.split(':')
  const l = r.lista.filter(x => !E.filtro || (kind === 'lugar' ? semLugar(E, x) : x.kind === kind && (!cat || x.category === cat))).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
  const sem = r.lista.filter(x => semLugar(E, x)).length
  const ops = [['', 'Tudo'], ...(sem || kind === 'lugar' ? [['lugar', `Débitos sem o lugar (${sem})`]] : []), ['gasto', 'Todos os gastos'], ...r.categorias.map(([c]) => [`gasto:${c}`, `Gastos: ${c}`]), ['entrada', 'Todas as entradas'], ...r.entradas.map(([c]) => [`entrada:${c}`, `Entradas: ${c}`])]
  if (!ops.some(([k]) => k === E.filtro)) ops.push([E.filtro, `${tipos[kind]}: ${cat}`])
  const total = k => soma(l.filter(x => x.kind === k)), partes = Object.keys(tipos).filter(total).map(k => `${tipos[k]} ${rs(total(k))}`)
  return `${topo('Extrato', `${nomeMes(E.mes, { month: 'long', year: 'numeric' })}, lançamento por lançamento`)}${barraMes()}
    <section class="cartao">${campo('Mostrar', `<select data-filtro>${opcoes(ops.map(([k, n]) => [esc(k), n]), esc(E.filtro))}</select>`)}
      <p class="nota">${l.length} ${l.length === 1 ? 'lançamento' : 'lançamentos'}${partes.length ? ` · ${partes.join(' · ')}` : ''}. Toque em um lançamento para trocar a categoria, ocultar ou editar.</p>
      ${l.length ? `<ul>${l.map(x => linhaLancamento(x, true)).join('')}</ul>` : '<p class="vazio">Nada lançado aqui. Toque no + para começar.</p>'}
      ${r.escondidos.length ? `<details class="ocultos"><summary>Ocultos (${r.escondidos.length})</summary><ul>${r.escondidos.map(x => `<li class="item"><div class="corpo"><b>${esc(x.title)}</b><small>${fmt(x.date, { day: 'numeric', month: 'short' })} · ${rs(cent(x.amount))}</small></div><button data-a="mostrar" data-id="${x.id}">Mostrar</button></li>`).join('')}</ul></details>` : ''}</section>`
}
const lidoEm = h => `Lido do banco ${new Date(h).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
function avisoBanco() {
  if (!E.ligado) return ''
  const n = duvidas(E).length, c = grupos(E.banco).length, frase = [n && `${n} ${n > 1 ? 'dúvidas' : 'dúvida'} de categoria`, c && `${c} ${c > 1 ? 'compras' : 'compra'} sem cartão`].filter(Boolean).join(' e ')
  return frase ? `<button class="largo conferir" data-a="aba" data-v="conferir">Responder ${frase}</button>` : ''
}
// O banco não diz a loja no débito: a pessoa escreve, e o app oferece os lugares que já conhece.
const campoLugar = () => `${campo('Onde foi?', `<input name="lugar" maxlength="80" list="lugares" autocomplete="off" placeholder="Mercado, posto, padaria…">`)}<datalist id="lugares">${lugares(E).map(l => `<option value="${esc(l)}">`).join('')}</datalist>`
const botoesCategoria = (x, extra = '') => `<div class="cores categorias" role="group" aria-label="Categoria">${categoriasDe(x.kind).map(c => `<button type="button" data-a="categoria" data-id="${x.id}" data-v="${esc(c)}" ${extra}>${esc(c)}</button>`).join('')}<button type="button" data-a="nova-categoria" data-id="${x.id}" ${extra}>+ Nova categoria</button></div>`
function telaPergunta() {
  const todas = duvidas(E), l = todas.filter(q => !E.puladas.has(q.chave)), q = l[0]
  if (!q) return todas.length ? `<section class="cartao"><p>Você pulou ${todas.length} ${todas.length > 1 ? 'perguntas' : 'pergunta'}. Elas estão na conta do mês como Outros.</p><button class="largo" data-a="rever">Ver de novo</button></section>` : ''
  const e = q.lista[0], n = q.lista.length, vagas = l.filter(k => k.vago).length
  return `<section class="cartao"><h2>Qual é a categoria?</h2><p class="nota">${l.length > 1 ? `Faltam ${l.length} perguntas. ` : ''}Já está na conta do mês como Outros.</p><p class="pergunta"><b>${esc(e.title)}</b><br>${n > 1 ? `${n} lançamentos, ` : `${fmt(e.date, { day: 'numeric', month: 'long' })}${q.vago && q.banco.hour ? ` às ${q.banco.hour}` : ''}, `}${rs(q.total)}</p>
    ${q.vago ? `<p class="nota">O banco não disse ${e.kind === 'entrada' ? 'de quem veio' : 'onde foi'}, então a resposta vale só para este.</p>` : '<p class="nota">Os próximos com este nome já vêm com a categoria que você escolher.</p>'}
    ${semLugar(E, e) ? `${campoLugar()}<button class="largo" data-a="lugar" data-id="${e.id}">Salvar lugar</button>` : ''}${botoesCategoria(e, 'data-todos="1"')}<div class="acoes"><button data-a="pular" data-v="${esc(q.chave)}">Pular</button>${e.kind === 'gasto' ? `<button data-a="ocultar" data-id="${e.id}" data-todos="1">Ocultar da conta do mês</button>` : ''}${q.vago && vagas > 1 ? `<button data-a="vagas">Deixar as ${vagas} sem nome em Outros</button>` : ''}</div></section>`
}
const foraDaConta = x => `<li class="item"><div class="corpo"><b>${esc(x.title)}</b><small>${fmt(x.date, { day: 'numeric', month: 'short' })} · ${x.source_name ? `${esc(x.source_name)} · ` : ''}${rs(cent(x.amount))}</small></div><button data-a="voltar" data-id="${x.id}">Voltar</button></li>`
function telaConferir() {
  const l = grupos(E.banco), recentes = (a, b) => b.date.localeCompare(a.date), ignorados = E.banco.filter(x => x.ignored && !x.entry_id).sort(recentes)
  const voltaram = ignorados.filter(x => x.reason === 'estorno'), fora = ignorados.filter(x => x.reason !== 'estorno'), desfeitos = E.banco.filter(x => x.entry_id && x.reason === 'estorno'), h = E.ligado?.synced_at
  const linha = x => { const s = sugestao(E, x), igual = parecido(E, x), mais = x.quantas - 1
    return `<li class="item"><button class="corpo" data-a="conferir" data-id="${x.id}"><b>${esc(s.title)}</b><small>${fmt(x.date, { day: 'numeric', month: 'short' })} · ${x.account === 'cartao' ? 'Cartão' : 'Conta'}${x.source_name ? ` ${esc(x.source_name)}` : ''}${x.parts > 1 ? ` · ${x.part} de ${x.parts}` : ''} · ${esc(s.category)}${s.shared ? ' · <span class="etiqueta">Da casa</span>' : ''}${mais ? ` · e mais ${mais} ${mais > 1 ? 'parcelas' : 'parcela'}` : ''}${igual ? '<br><span class="atraso">Talvez você já tenha lançado</span>' : ''}${x.reason === 'passagem' ? '<br><span class="atraso">Entrou e saiu o mesmo valor neste dia</span>' : ''}${semLoja(x) ? `<br>O banco não disse ${x.kind === 'entrada' ? 'de quem veio' : 'onde foi'}. Toque para escrever.` : ''}</small></button>
      <span class="valor ${x.kind === 'entrada' ? 'mais-dinheiro' : ''}">${x.kind === 'entrada' ? '+' : '−'} ${rs(cent(x.amount))}</span>${igual || semLoja(x) || x.reason === 'passagem' ? '' : `<button class="aceitar" data-a="aceitar" data-id="${x.id}" aria-label="Lançar ${esc(s.title)}">✓</button>`}</li>` }
  return `${topo('Do banco', h ? lidoEm(h) : 'Ainda não li o banco')}
    ${telaPergunta()}${l.length ? `<section class="cartao"><h2>De qual cartão são?</h2><p class="nota">Toque em uma compra e escolha o cartão. As outras deste banco entram sozinhas depois disso.</p><ul>${l.map(linha).join('')}</ul></section>` : ''}
    <section class="cartao"><p class="nota">Tudo o que vem do banco é lançado sozinho. Só você vê esta tela.${l.length || duvidas(E).length ? '' : ' Não há nenhuma dúvida agora.'}</p><button class="largo" data-a="ler-banco">Buscar no banco agora</button></section>
    ${desfeitos.length ? `<section class="cartao"><h2>Devolvidos depois de lançados</h2><p class="nota">O banco devolveu este dinheiro, mas o lançamento continua contando. Abra e apague se não foi pago.</p><ul>${desfeitos.map(x => linhaLancamento(E.lancamentos.find(e => e.id === x.entry_id))).join('')}</ul></section>` : ''}
    ${voltaram.length ? `<section class="cartao"><h2>Débitos que o banco devolveu</h2><p class="nota">O banco tentou cobrar e devolveu ${rs(soma(voltaram))}. Não conta como gasto, mas pode ser <b>parcela em atraso</b>. Aqui fica só a última tentativa de cada banco.</p><ul>${voltaram.map(foraDaConta).join('')}</ul></section>` : ''}
    ${fora.length ? `<section class="cartao"><h2>Ignorados</h2><p class="nota">Pagamento de fatura e transferência entre suas contas não contam como gasto. O que você apaga também vem para cá. Toque em Voltar para lançar.</p><ul>${fora.map(foraDaConta).join('')}</ul></section>` : ''}`
}
const linhaConta = c => { const atraso = !c.pago && c.vence < hoje()
  return `<li class="item ${c.pago ? 'feita' : ''}"><input type="checkbox" data-pagar="${c.tipo}" data-id="${c.id}" ${c.pago ? 'checked' : ''} aria-label="${esc(c.nome)} paga">
      <button class="corpo" data-a="editar" data-t="${c.tipo === 'conta' ? 'conta' : 'cartao'}" data-id="${c.id}"><b>${esc(c.nome)}</b><small><span class="${atraso ? 'atraso' : ''}">${atraso ? 'Atrasada, venceu' : 'Vence'} dia ${Number(c.vence.slice(8))}</span> · ${dono(c)}</small></button><span class="valor">${rs(c.valor)}</span></li>` }
function telaContas() {
  const l = contasDoMes(E, E.mes, E.quem), falta = l.filter(c => !c.pago).reduce((t, c) => t + c.valor, 0)
  return `${topo(`Contas de ${nomeMes(E.mes)}`, l.length ? falta ? `Falta pagar ${rs(falta)}` : 'Tudo pago' : 'Nenhuma conta neste mês')}${barraMes()}
    <section class="cartao">${l.length ? `<ul>${l.map(linhaConta).join('')}</ul>` : '<p class="vazio">Cadastre luz, escola, aluguel e outras contas que se repetem.</p>'}<button class="largo" data-a="nova" data-v="conta">+ Conta a pagar</button></section>`
}
function telaCartoes() {
  const m = E.mes, l = E.cartoes.filter(c => visto(E.quem, c))
  const prox = Array.from({ length: 6 }, (_, i) => somarMes(m, i)).map(x => [x, l.reduce((t, c) => t + fatura(E, c.id, x), 0)]), max = Math.max(...prox.map(p => p[1]))
  return `${topo(`Faturas de ${nomeMes(m)}`, 'Compras aparecem no mês em que a fatura vence')}${barraMes()}<div class="duas"><div>
    ${l.map(c => { const itens = E.lancamentos.filter(x => x.card_id === c.id && x.month === m)
      return `<section class="cartao"><h2><span>${esc(c.name)}</span><button data-a="editar" data-t="cartao" data-id="${c.id}">Editar</button></h2><p class="nota">Fecha dia ${c.closing_day}, vence dia ${c.due_day} · ${dono(c)}</p>
        <p><strong>${rs(soma(itens))}</strong></p>${itens.length ? `<ul>${itens.map(x => linhaLancamento(x)).join('')}</ul>` : ''}${c.shared ? '<p class="nota">Compras que o outro não dividiu não entram neste total.</p>' : ''}</section>` }).join('') || '<p class="vazio">Nenhum cartão cadastrado.</p>'}
    <button class="largo" data-a="nova" data-v="cartao">+ Cartão</button></div>
    ${max ? `<section class="cartao"><h2>Já comprometido</h2>${prox.map(([x, v]) => medida(nomeMes(x, { month: 'long', year: 'numeric' }), v, max, rs(v))).join('')}</section>` : ''}</div>`
}
function cartaoParte({ dividas: p, entradas }) {
  if (E.quem === 'casa' || E.mes < mesDe(hoje())) return ''
  const x = E.parteDividas[0], pc = Number(x?.percent ?? 0).toLocaleString('pt-BR')
  if (!x) return `<section class="cartao"><h2>Para as dívidas</h2><p class="nota">Separe um percentual das entradas do mês. Ele conta no total orçado.</p><button class="largo" data-a="nova" data-v="parte">Escolher percentual</button></section>`
  const vai = p.destinos.map(d => { const n = d.parts === 1 && d.valor < d.falta ? Math.ceil(d.falta / d.valor) : 0
    return `<li class="item"><div class="corpo"><b>${esc(d.title)}</b><small>${d.parts > 1 ? `parcela ${d.paid_parts + 1} de ${d.parts}` : `de ${rs(d.falta)}`}${n ? ` · nesse ritmo, ${n} meses` : ''}</small></div><span class="valor">${rs(d.valor)}</span></li>` }).join('')
  return `<section class="cartao"><h2>Para as dívidas</h2><button class="corpo meta parte" data-a="editar" data-t="parte" data-id="${x.id}"><b>${pc}% das entradas</b><b>${rs(p.valor)}</b></button><p class="nota">${pc}% de ${rs(entradas)}. Já está no total orçado. Toque para mudar.</p>
    ${vai ? `<p class="nota">Pela ordem do plano, vai para:</p><ul>${vai}</ul>` : ''}${p.resto ? `<p class="nota">${rs(p.resto)} ainda sem destino. As outras dívidas do plano não têm valor combinado.</p>` : ''}<button class="largo" data-a="aba" data-v="dividas">Ver plano de dívidas</button></section>`
}
// Fixo repete todo mês; sem fixar, vale até o mês da tela. Parcela com fim mais à frente não tem o botão.
function itemOrcado(x) {
  const agora = E.mes >= mesDe(hoje()), fixo = !x.last_month, some = fixo || x.last_month === E.mes
  const detalhe = [fixo ? '' : x.last_month === E.mes ? `só até ${nomeMes(E.mes)}` : `até ${nomeMes(x.last_month, { month: 'short', year: 'numeric' })}`, x.note].filter(Boolean).map(esc).concat(x.shared ? dono(x) : []).join(' · ')
  return `<li class="orcado"><div class="linha"><div><b>${esc(x.title)}</b><small>${detalhe}</small></div><span class="valor">${rs(cent(x.amount))}</span></div>
    <div class="botoes">${agora && some ? `<button data-a="fixar" data-id="${x.id}" aria-pressed="${fixo}" aria-label="${fixo ? 'Fixo todo mês' : 'Fixar todo mês'}: ${esc(x.title)}">${fixo ? '✓ Fixo' : 'Fixar'}</button>` : ''}<button data-a="editar" data-t="orcamento" data-id="${x.id}" aria-label="Editar ${esc(x.title)}">Editar</button>${agora ? `<button class="perigo" data-a="tirar" data-id="${x.id}" aria-label="Tirar ${esc(x.title)}">Tirar</button>` : ''}</div></li>`
}
function telaOrcamento() {
  const agora = mesDe(hoje()), o = orcamento(E, E.mes, E.quem, agora), base = somarMes(agora, -1), montar = E.ligado && !E.orcamentos.some(x => x.base_month && x.owner_id === E.eu.id), futuro = E.mes > agora && !o.gastou, l = o.categorias
  if (!E.abriu && l.length) { E.abriu = true; E.abertas.add(l[0].nome) }
  const todas = l.length > 0 && l.every(c => E.abertas.has(c.nome))
  const conta = (n, v, k = '') => `<div class="${k}"><dt>${n}</dt><dd>${rs(v)}</dd></div>`
  return `${topo('Orçamento', nomeMes(E.mes, { month: 'long', year: 'numeric' }))}${barraMes()}
    <section class="cartao"><dl class="extrato">${conta('Entradas', o.entradas)}${conta('− Gastos', o.orcado - o.dividas.valor)}${o.dividas.valor ? conta(`− Dívidas (${o.dividas.percentual.toLocaleString('pt-BR')}%)`, o.dividas.valor) : ''}${conta(o.sobra < 0 ? 'Falta' : 'Sobra', Math.abs(o.sobra), o.sobra < 0 ? 'final atraso' : 'final')}</dl></section>
    ${E.tirado ? `<p class="desfazer" role="status"><span>${esc(E.tirado.title)} saiu do orçamento</span><button data-a="desfazer">Desfazer</button></p>` : ''}
    <section class="cartao"><h2><span>Gastos do mês</span>${l.length > 1 ? `<button data-a="abrir-todas" data-v="${todas ? '' : 1}">${todas ? 'Fechar tudo' : 'Abrir tudo'}</button>` : ''}</h2>${l.length ? l.map(c => `<details class="orcada" data-categoria="${esc(c.nome)}" ${E.abertas.has(c.nome) ? 'open' : ''}><summary class="com-selo">${selo(c.nome)}${futuro ? `<div class="medida"><div class="linha"><span>${esc(c.nome)}</span><strong>${rs(c.orcado)}</strong></div><small>${c.itens.length} ${c.itens.length === 1 ? 'item' : 'itens'}</small></div>` : medida(c.nome, c.gasto, c.orcado, `${rs(c.gasto)} <small>de ${rs(c.orcado)}</small>`)}</summary><ul>${c.itens.map(itemOrcado).join('')}</ul></details>`).join('') : '<p class="vazio">Nada no orçamento deste mês.</p>'}
      <button class="largo" data-a="nova" data-v="orcamento">+ Item no orçamento</button>${montar ? `<button class="principal largo" data-a="montar-orcamento" data-v="${base}">Montar com base em ${nomeMes(base)}</button>` : ''}</section>
    ${cartaoParte(o)}
    ${o.fora.length ? `<section class="cartao"><h2>Gasto sem orçamento</h2><p class="nota">Categorias com gasto neste mês e nenhum valor planejado.</p>${porCategoria(o.fora, 'gasto', o.gastou)}</section>` : ''}`
}
const quando = x => !x.due_month ? 'Sem data' : x.due_day ? fmt(vencimento(x.due_month, x.due_day), { day: 'numeric', month: 'long', year: 'numeric' }) : nomeMes(x.due_month, { month: 'long', year: 'numeric' })
function telaDividas() {
  const p = planoDeDividas(E, E.quem), prox = p.proxima, o = orcamento(E, E.mes, E.quem, mesDe(hoje())), novo = '<button class="largo" data-a="nova" data-v="divida">+ Dívida</button>'
  const cabeca = `${topo('Dívidas', 'Na ordem em que você vai pagar')}${barraMes()}`
  if (!p.lista.length) return `${cabeca}<section class="cartao"><p class="vazio">Nenhuma dívida aqui. Coloque as suas na ordem em que vai pagar. Só você vê, a não ser que marque “Da casa”.</p>${novo}</section>`
  const abertas = p.lista.filter(x => !x.quitada), depois = abertas.slice(1), quitadas = p.lista.filter(x => x.quitada), livre = o.dividas.valor + Math.max(0, o.sobra)
  return `${cabeca}<section class="saldo"><small>Falta quitar</small><strong>${rs(p.falta)}</strong><div class="andamento"><span class="barra"><i style="width:${p.total ? p.pago / p.total * 100 : 0}%"></i></span><small>Já quitado ${rs(p.pago)} de ${rs(p.total)}</small></div>${p.cheio > p.falta ? `<p>Sem os descontos, seriam ${rs(p.cheio)}.</p>` : ''}</section>
    ${o.dividas.valor ? `<button class="largo cartao livre" data-a="aba" data-v="orcamento"><span>Livre para dívidas em ${nomeMes(E.mes)}<small>${rs(o.dividas.valor)} separados${o.sobra > 0 ? ` + ${rs(o.sobra)} de sobra` : ''}</small></span><b>${rs(livre)}</b></button>` : ''}
    ${prox ? `<section class="cartao proxima"><h2>Agora</h2><div class="com-data">${dataDivida(prox)}<div><b>${esc(prox.title)}</b><br><strong>${prox.settle_amount == null ? 'Valor a negociar' : rs(prox.proxima)}</strong>${prox.parts > 1 ? ` · parcela ${prox.paid_parts + 1} de ${prox.parts}` : ''}</div></div>${prox.how ? `<p class="nota">${esc(prox.how)}</p>` : ''}${prox.note ? `<p class="nota">${esc(prox.note)}</p>` : ''}
      <button class="principal largo" data-a="pagar-divida" data-id="${prox.id}">${prox.parts > 1 ? 'Marcar parcela como paga' : 'Marcar como paga'}</button><button class="largo" data-a="editar" data-t="divida" data-id="${prox.id}">Editar</button></section>` : '<section class="cartao"><p><b>Tudo quitado.</b></p></section>'}
    <section class="cartao">${depois.length ? `<h2>Depois</h2><ul>${depois.map(linhaDivida).join('')}</ul>` : ''}${quitadas.length ? `<details class="ocultos"><summary>Quitadas (${quitadas.length})</summary><ul>${quitadas.map(x => `<li class="item feita"><button class="corpo" data-a="editar" data-t="divida" data-id="${x.id}"><b>${esc(x.title)}</b></button><span class="valor">${rs(x.total)}</span></li>`).join('')}</ul></details>` : ''}
      <p class="nota">Toque em uma dívida para mudar valores ou ver a nota. Marcar aqui não cria gasto: o pagamento já vem do banco.</p>${novo}</section>`
}
function telaMenu() {
  const n = contasDoMes(E, E.mes).filter(c => !c.pago).length, d = E.ligado ? duvidas(E).length + grupos(E.banco).length : 0
  const sub = { contas: n ? `${n} em aberto em ${nomeMes(E.mes)}` : `Nada em aberto em ${nomeMes(E.mes)}`, cartoes: 'Faturas e o que já está comprometido', planos: 'Quanto gastar por categoria e quanto juntar', conferir: d ? `${d} para responder` : E.ligado ? 'Nada para responder' : 'Nenhum banco ligado', ajustes: 'Cores, banco, avisos e Face ID' }
  return `${topo('Mais', esc(E.pessoas.map(p => p.name).join(' e ')))}<section class="cartao menu"><ul>${Object.entries(FILHAS).map(([k, t]) => `<li><button data-a="aba" data-v="${k}"><span class="selo">${icone(k === 'conferir' ? 'banco' : k)}</span><span><b>${t}</b><small>${sub[k]}</small></span>${icone('ir')}</button></li>`).join('')}</ul></section>`
}
function telaPlanos() {
  const lim = E.limites.filter(l => visto(E.quem, l)), eco = E.economias.filter(s => visto(E.quem, s))
  return `${topo('Limites e economias', nomeMes(E.mes, { month: 'long', year: 'numeric' }))}${barraMes()}<div class="duas">
    <section class="cartao"><h2>Limites do mês</h2>${lim.map(l => { const u = usoDoLimite(E, l, E.mes), v = cent(l.amount)
      return `<button class="corpo meta" data-a="editar" data-t="limite" data-id="${l.id}">${medida(l.category, u, v, `${rs(u)} de ${rs(v)}`)}<small>${u > v ? `<span class="atraso">Passou ${rs(u - v)}</span>` : `Ainda pode ${rs(v - u)}`} · ${dono(l)}</small></button>` }).join('') || '<p class="vazio">Escolha quanto gastar por mês em cada categoria.</p>'}
      <button class="largo" data-a="nova" data-v="limite">+ Limite</button></section>
    <section class="cartao"><h2>Economias</h2>${eco.map(s => { const g = guardado(E, s.id), v = cent(s.target)
      return `<button class="corpo meta" data-a="editar" data-t="economia" data-id="${s.id}">${medida(s.title, Math.min(g, v), v, `${rs(g)} de ${rs(v)}`)}<small>${g >= v ? 'Meta alcançada' : `Faltam ${rs(v - g)}`}${s.deadline ? ` · até ${fmt(s.deadline, { month: 'short', year: 'numeric' })}` : ''} · ${dono(s)}</small></button><div class="acoes"><button data-a="nova" data-v="guardar" data-id="${s.id}">Guardar</button><button data-a="nova" data-v="retirar" data-id="${s.id}">Retirar</button></div>` }).join('') || '<p class="vazio">Junte para uma viagem, uma reserva ou a casa.</p>'}
      <button class="largo" data-a="nova" data-v="economia">+ Meta de economia</button></section></div>`
}
const podeAvisar = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const cartaoAvisos = () => !E.ligado ? '' : `<section class="cartao"><h2>Avisos de movimentação</h2>${E.avisos ? '<p>Ligados neste aparelho. O app procura novidades de hora em hora, das 7h às 23h. Os bancos costumam mandar os dados à Pluggy uma vez por dia, então o aviso não chega na hora da compra.</p><button class="largo" data-a="parar-avisos">Desligar neste aparelho</button>'
  : podeAvisar() ? '<p>Receba um aviso neste aparelho quando o banco mostrar movimentação nova. O aviso mostra o nome e o valor.</p><button class="principal largo" data-a="avisos">Ligar avisos</button>'
  : '<p>No iPhone, os avisos só funcionam com o app na Tela de Início. No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”. Depois abra o Finanças pelo ícone e volte aqui.</p>'}</section>`
const fontesDoBanco = () => E.ligado ? [...new Map(E.banco.filter(x => x.source).map(x => [x.source, `${x.source_name ?? 'Sem nome'} (${x.account === 'cartao' ? 'cartão' : 'conta'})`]))] : []
const telaAjustes = () => `${topo('Ajustes', esc(E.pessoas.map(p => p.name).join(' e ')))}
  <section class="cartao"><h2>Aparência</h2><div class="cores" role="group" aria-label="Cor">${Object.entries(CORES).map(([k, [n, c]]) => `<button data-a="tema" data-k="cor" data-v="${k}" aria-pressed="${tema.cor === k}"><i style="background:${c}"></i>${n}</button>`).join('')}</div>${seg('tema', 'modo', { claro: 'Claro', escuro: 'Escuro', auto: 'Automático' }, tema.modo)}</section>
  <section class="cartao"><h2>Quem vê o quê</h2><p>Tudo o que você lança é só seu. Para dividir, marque <b>Da casa</b>: aí os dois veem e podem alterar.</p></section>
  <section class="cartao"><h2>Banco</h2>${E.ligado ? '<p>Ligado pela Pluggy, só para leitura. As compras são lançadas sozinhas, e o app pergunta a categoria quando tem dúvida.</p><div class="acoes"><button data-a="aba" data-v="conferir">Ver o que veio do banco</button><button data-a="mais-banco">Adicionar outro banco</button></div>' : '<p>Nenhum banco ligado a você. Os lançamentos são feitos à mão.</p><button class="principal largo" data-a="ligar-banco">Ligar meu banco</button>'}
    ${E.ligado && !E.ligado.slot ? '<div class="acoes"><button data-a="ligar-banco">Trocar chaves</button><button data-a="desligar-banco">Desligar banco</button></div><p class="nota">Desligar apaga as chaves e a lista vinda do banco. O que você já lançou continua.</p>' : ''}</section>
  ${fontesDoBanco().length ? `<section class="cartao"><h2>O que entra na conta do mês</h2><p class="nota">Desmarcado, os gastos lançados desta conta ou cartão saem da conta do mês e do “Faltou no mês”. Nada é apagado, e eles continuam em Contas, Cartões e Planos.</p>${fontesDoBanco().map(([id, nome]) => `<label class="chave"><input type="checkbox" data-fonte="${esc(id)}" ${E.ligado.hidden?.includes(id) ? '' : 'checked'}><span>${esc(nome)}</span></label>`).join('')}</section>` : ''}
  ${E.regras.length ? `<section class="cartao"><h2>Regras por nome</h2><p class="nota">Valem para o que vem do banco.</p><ul>${E.regras.map(r => `<li class="item"><div class="corpo"><b>${esc(r.match)}</b><small>${r.kind === 'entrada' ? 'Entrada' : 'Gasto'} · ${esc(r.category)}${r.shared ? ' · <span class="etiqueta">Da casa</span>' : ''}</small></div><button data-a="apagar" data-t="fin_rules" data-c="id" data-id="${r.id}">Apagar</button></li>`).join('')}</ul></section>` : ''}
  ${cartaoTranca()}
  ${cartaoAvisos()}
  <section class="cartao"><h2>Avisos de vencimento</h2><p>Chegam pelo Google Agenda, às 9h. Cada um precisa ter conectado a própria agenda no planner.</p><a class="botao" href="../">Abrir o planner</a></section>
  <button class="perigo largo" data-a="sair">Sair da conta</button>`
const telaEntrar = () => { app.innerHTML = `<main class="entrada"><img class="logo" src="logo.svg" alt="" width="88" height="88"><h1>Finanças da casa</h1><p>Use o mesmo e-mail e senha do planner.</p><form data-f="entrar"><label>E-mail<input name="email" type="email" autocomplete="email" required></label><label>Senha<input name="senha" type="password" autocomplete="current-password" required></label><button class="principal">Entrar</button></form></main>` }
const telaSemFamilia = () => { app.innerHTML = '<main class="entrada"><h1>Falta entrar na família</h1><p>Abra o planner, crie a família ou use o código de convite. Depois volte aqui.</p><a class="botao" href="../">Abrir o planner</a><button data-a="sair">Sair da conta</button></main>' }

// ---------- formulários ----------
const campo = (n, html) => `<label>${n}${html}</label>`
const opcoes = (l, v) => l.map(([k, n]) => `<option value="${k}" ${String(k) === String(v ?? '') ? 'selected' : ''}>${esc(n)}</option>`).join('')
const texto = (n, nome, v, dica = '') => campo(n, `<input name="${nome}" maxlength="${nome === 'name' ? 40 : 80}" value="${esc(v)}" placeholder="${dica}" required>`)
const valor = (n, nome, v) => campo(n, `<input name="${nome}" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${v ? paraCampo(v) : ''}" required>`)
const categorias = (l, v) => campo('Categoria', `<select name="category">${opcoes((v && !l.includes(v) ? [...l, v] : l).map(c => [c, c]), v)}</select>`)
const dias = (n, nome, v) => campo(n, `<select name="${nome}" required>${opcoes(Array.from({ length: 31 }, (_, i) => [i + 1, `Dia ${i + 1}`]), v)}</select>`)
const repete = x => campo('Repete', `<select name="repete">${opcoes([['sempre', 'Todo mês'], ['uma', `Só em ${nomeMes(x.first_month ?? E.mes)}`], ...(x.id ? [['fim', `Até ${nomeMes(E.mes)} e depois para`]] : [])], x.last_month ? x.last_month === x.first_month ? 'uma' : 'fim' : 'sempre')}</select>`)
const fimDe = (d, ini) => d.repete === 'sempre' ? null : d.repete === 'uma' || E.mes < ini ? ini : E.mes
const avisoDe = v => campo('Avisar no celular', `<select name="remind_days">${opcoes([['', 'Não avisar'], [0, 'No dia'], [1, '1 dia antes'], [3, '3 dias antes'], [7, '7 dias antes']], v)}</select>`)
const casa = (x, fixo) => fixo ? `<p class="nota">${x.shared ? 'Da casa: os dois veem e podem alterar.' : 'Particular: só você vê.'}</p>` : `<label class="chave"><input type="checkbox" name="shared" ${x.shared ? 'checked' : ''}><span>Da casa<small>Os dois veem e podem alterar. Desmarcado, só você vê.</small></span></label>`
// Guarda a diferença em meses, para continuar certa se o dia mudar.
const contaEm = (dia, v = 0) => campo('Conta em qual mês', `<select name="desvio">${opcoes([-1, 0, 1].map(n => [n, nomeMes(somarMes(mesDe(dia), n), { month: 'long', year: 'numeric' })]), v)}</select>`)
const avulsa = v => `<label class="chave"><input type="checkbox" name="extra" ${v ? 'checked' : ''}><span>Dinheiro eventual<small>13º, reembolso, cashback. Entra no mês, mas aparece separado da renda de sempre.</small></span></label>`
function abrir(titulo, form, corpo, apagar) {
  janela.innerHTML = `<form data-f="${form}"><h2>${titulo}<button type="button" data-a="fechar" aria-label="Fechar">×</button></h2>${corpo}<p class="erro-form" role="alert" hidden></p><button class="principal largo">Salvar</button>${apagar ? `<button type="button" class="perigo largo" data-a="apagar" data-t="${apagar[0]}" data-c="${apagar[1]}" data-id="${apagar[2]}">${apagar[3] ?? 'Apagar'}</button>` : ''}</form>`
  if (!janela.open) janela.showModal()
  janela.scrollTop = 0; ajustarForm()
}
const oculto = x => `<input type="hidden" name="id" value="${x.id ?? ''}">`
const desvioDe = x => { const [a, b] = [data(x.month), data(x.date)]; return Math.max(-1, Math.min(1, (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth())) }
const formularios = {
  lancamento(x) {
    const novo = !x.id, gasto = x.kind === 'gasto', nome = { gasto: 'gasto', entrada: 'entrada', guardar: 'economia' }[x.kind], ligado = x.bill_id || x.saving_id, parcelado = x.parts > 1
    abrir(novo ? (gasto ? 'Novo gasto' : 'Nova entrada') : `Editar ${nome}`, 'lancamento', `${oculto(x)}<input type="hidden" name="kind" value="${x.kind}">${texto('O que é?', 'title', x.title)}
      ${parcelado ? `<p class="nota">Parcela ${x.part} de ${x.parts}, ${rs(cent(x.amount))}. Nome, categoria e divisão mudam em todas. Para mudar o valor, apague e lance de novo.</p>` : `<div class="duplo">${valor(x.amount < 0 ? 'Valor retirado' : 'Valor total', 'amount', x.amount && Math.abs(x.amount))}${campo('Dia', `<input type="date" name="date" value="${x.date ?? hoje()}" required>`)}</div>`}
      ${x.saving_id ? '' : categorias(categoriasDe(x.kind), x.category)}
      ${gasto && !parcelado && !x.bill_id ? `${campo('Como pagou', `<select name="card_id">${opcoes([['', 'Pix, débito ou dinheiro'], ...E.cartoes.map(c => [c.id, c.name])], x.card_id)}</select>`)}
        <div data-cartao hidden>${novo ? `<div class="duplo">${campo('Parcelas', `<select name="parts">${opcoes(Array.from({ length: 48 }, (_, i) => [i + 1, i ? `${i + 1}x` : 'À vista']), 1)}</select>`)}<div data-parcelado>${campo('Começar da parcela', '<select name="de"></select>')}</div></div>` : ''}<p class="nota" data-dica></p></div>` : ''}
      ${!novo && !parcelado && !x.card_id && !ligado ? contaEm(x.date, desvioDe(x)) : ''}${x.kind === 'entrada' ? avulsa(x.extra) : ''}${casa(x, ligado)}`, x.id && (parcelado ? ['fin_entries', 'group_id', x.group_id, `Apagar as ${x.parts} parcelas`] : ['fin_entries', 'id', x.id]))
  },
  conferir(x) {
    const s = sugestao(E, x), igual = parecido(E, x), cartao = cartaoDe(E, x)
    abrir('Conferir', 'conferir', `<input type="hidden" name="id" value="${x.id}"><p class="nota">${esc(x.title)} · ${fmt(x.date, { day: 'numeric', month: 'long' })} · ${rs(cent(x.amount))}${x.parts > 1 ? ` · parcela ${x.part} de ${x.parts}${x.quantas > 1 ? `, lança ${x.quantas} parcelas` : ''}` : ''}</p>
      ${igual ? `<p class="nota"><b>Parece com:</b> ${esc(igual.title)}, ${fmt(igual.date, { day: 'numeric', month: 'short' })}</p><button type="button" class="largo" data-a="e-o-mesmo" data-id="${x.id}" data-e="${igual.id}">É o mesmo, não lançar de novo</button>` : ''}
      ${texto('O que é?', 'title', s.title)}${categorias(categoriasDe(x.kind), s.category)}
      ${x.account === 'cartao' ? E.cartoes.length ? campo('Qual cartão', `<select name="card_id">${opcoes([...cartao ? [] : [['', 'Escolha']], ...E.cartoes.map(c => [c.id, c.name])], cartao)}</select>`) : '<p class="nota">Cadastre o cartão antes de lançar, para a compra entrar na fatura.</p>' : contaEm(x.date)}${x.kind === 'entrada' ? avulsa(s.extra) : ''}${casa(s)}
      <div class="regra"><label class="chave"><input type="checkbox" name="sempre"><span>Fazer sempre assim<small>As próximas com este nome já vêm com esta categoria e divisão.</small></span></label>
        <div>${campo('Quando o nome tiver', `<input name="trecho" maxlength="60" autocomplete="off" value="${esc(pedaco(x))}">`)}<label class="chave"><input type="checkbox" name="antigos"><span>Corrigir as já lançadas<small>Muda só a categoria do que veio do banco com este nome.</small></span></label></div></div>`)
    $('button.principal', janela).insertAdjacentHTML('afterend', `<button type="button" class="largo" data-a="ignorar" data-id="${x.id}">Ignorar</button>`)
  },
  banco: () => abrir(E.ligado ? 'Trocar chaves' : 'Ligar meu banco', 'banco', `<p class="nota">A ligação é feita pela Pluggy, só para leitura: ela não paga nem transfere.</p>
    <ol class="passos"><li>Entre em <a href="https://meu.pluggy.ai" target="_blank" rel="noopener">meu.pluggy.ai</a> e conecte o seu banco.</li><li>Em <a href="https://passport.pluggy.ai/acesso-api" target="_blank" rel="noopener">passport.pluggy.ai/acesso-api</a>, crie as chaves e copie o Client ID e o Client Secret.</li><li>Na mesma página, em “Conexões na API”, copie o Item ID do banco.</li></ol>
    ${campo('Client ID', '<input name="client_id" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" required>')}
    ${campo('Client Secret', '<input name="client_secret" type="password" maxlength="200" autocomplete="new-password" required>')}
    ${campo('Item ID (se tiver mais de um, separe por vírgula)', '<textarea name="itens" rows="2" maxlength="1000" autocapitalize="off" spellcheck="false" required></textarea>')}
    <p class="nota">Só você vê as suas compras. As chaves ficam guardadas no servidor e o app nunca as mostra de novo. Nunca coloque aqui a senha do banco.</p>`),
  maisBanco: () => abrir('Adicionar outro banco', 'mais-banco', `<ol class="passos"><li>Confira se o banco já está conectado em <a href="https://meu.pluggy.ai" target="_blank" rel="noopener">meu.pluggy.ai</a>.</li><li>Em <a href="https://passport.pluggy.ai/acesso-api" target="_blank" rel="noopener">passport.pluggy.ai/acesso-api</a>, procure “Conexões na API” e copie o Item ID deste banco.</li></ol>
    ${campo('Item ID', '<textarea name="itens" rows="2" maxlength="1000" autocapitalize="off" spellcheck="false" required></textarea>')}<p class="nota">Use a mesma conta da Pluggy que já está ligada aqui.</p>`),
  prevista: x => abrir(x.id ? 'Editar entrada de todo mês' : 'Entrada de todo mês', 'prevista', `${oculto(x)}<input type="hidden" name="match" value="${esc(x.match)}">${texto('O que é?', 'title', x.title, 'Salário, aluguel…')}<div class="duplo">${valor('Quanto costuma ser', 'amount', x.amount)}${dias('Costuma cair', 'due_day', x.due_day ?? 5)}</div>${categorias(categoriasDe('entrada'), x.category)}
    <p class="nota">Aparece como previsto em cada mês, até o dinheiro chegar com este nome.</p>${casa(x, x.id)}`, x.id && ['fin_incomes', 'id', x.id, 'Apagar previsão']),
  divida: x => abrir(x.id ? 'Editar dívida' : 'Nova dívida', 'divida', `${oculto(x)}${texto('Com quem?', 'title', x.title)}<div class="duplo">${valor('Valor cheio', 'full_amount', x.full_amount)}${valor('Valor para quitar', 'settle_amount', x.settle_amount).replace(' required', '')}</div><p class="nota">Deixe o valor para quitar vazio enquanto não houver acordo.</p>
    <div class="duplo">${campo('Parcelas', `<select name="parts">${opcoes(Array.from({ length: 120 }, (_, i) => [i + 1, i ? `${i + 1}x` : 'À vista']), x.parts ?? 1)}</select>`)}${campo('Já pagas', `<input name="paid_parts" type="number" inputmode="numeric" min="0" max="120" value="${x.paid_parts ?? 0}" required>`)}</div>
    <div class="duplo">${campo('Mês previsto', `<input name="due_month" type="month" value="${x.due_month?.slice(0, 7) ?? ''}">`)}${campo('Dia', `<select name="due_day">${opcoes([['', 'Sem dia certo'], ...Array.from({ length: 31 }, (_, i) => [i + 1, `Dia ${i + 1}`])], x.due_day)}</select>`)}</div>
    ${campo('Ordem no plano', `<input name="position" type="number" inputmode="numeric" min="1" max="999" value="${x.position ?? Math.max(0, ...E.dividas.map(k => k.position)) + 1}" required>`)}
    ${campo('Como pagar', `<input name="how" maxlength="200" value="${esc(x.how)}">`)}${campo('Situação', `<input name="status" maxlength="80" value="${esc(x.status)}">`)}${campo('Nota', `<textarea name="note" rows="3" maxlength="500">${esc(x.note)}</textarea>`)}${casa(x, x.id)}`, x.id && ['fin_debts', 'id', x.id]),
  parte: x => abrir('Para as dívidas', 'parte', `${oculto(x)}${campo('Percentual das entradas do mês', `<input name="percent" inputmode="decimal" required maxlength="5" value="${x.percent ? Number(x.percent).toLocaleString('pt-BR') : 10}">`)}<p class="nota">Conta sobre as entradas recebidas e previstas do mês. Só você vê.</p>`, x.id && ['fin_debt_share', 'id', x.id, 'Tirar do orçamento']),
  orcamento(x) {
    abrir(x.id ? 'Editar item' : 'Novo item no orçamento', 'orcamento', `${oculto(x)}${texto('O que é?', 'title', x.title)}${valor('Quanto por mês', 'amount', x.amount)}${categorias(categoriasDe('gasto'), x.category)}${repete(x)}
      ${campo('Nota (opcional)', `<input name="note" maxlength="300" value="${esc(x.note)}">`)}${casa(x, x.id)}
      ${x.history?.length ? `<details class="ocultos"><summary>Compras de ${nomeMes(x.base_month)} (${x.history.length})</summary><ul>${x.history.map(h => `<li class="item"><div class="corpo"><b>${esc(h.nome)}</b><small>${fmt(h.dia, { day: 'numeric', month: 'short' })}</small></div><span class="valor">${rs(cent(h.valor))}</span></li>`).join('')}</ul></details>` : ''}`, x.id && ['fin_budget', 'id', x.id, 'Excluir do orçamento'])
    if (x.id) $('button.principal', janela).insertAdjacentHTML('afterend', `<button type="button" class="largo" data-a="lancar-item" data-id="${x.id}">Lançar como gasto</button>`)
  },
  conta: x => abrir(x.id ? 'Editar conta' : 'Nova conta a pagar', 'conta', `${oculto(x)}${texto('Qual conta?', 'title', x.title, 'Luz, escola, aluguel…')}<div class="duplo">${valor('Valor aproximado', 'amount', x.amount)}${dias('Vence', 'due_day', x.due_day ?? 10)}</div>${categorias(categoriasDe('gasto'), x.category ?? 'Casa')}
    ${repete(x)}${avisoDe(x.id ? x.remind_days : 1)}${casa(x, x.id)}`, x.id && ['fin_bills', 'id', x.id]),
  cartao: x => abrir(x.id ? 'Editar cartão' : 'Novo cartão', 'cartao', `${oculto(x)}${texto('Nome do cartão', 'name', x.name, 'Um apelido')}<p class="nota">Use só um apelido. Nunca coloque o número do cartão.</p><div class="duplo">${dias('Fecha', 'closing_day', x.closing_day ?? 28)}${dias('Vence', 'due_day', x.due_day ?? 5)}</div>${avisoDe(x.id ? x.remind_days : 1)}${casa(x, x.id)}`, x.id && ['fin_cards', 'id', x.id]),
  limite: x => abrir(x.id ? 'Editar limite' : 'Novo limite', 'limite', `${oculto(x)}${categorias(categoriasDe('gasto'), x.category)}${valor('Quanto pode gastar por mês', 'amount', x.amount)}${casa(x, x.id)}<p class="nota">O limite da casa soma os gastos da casa. O particular soma só os seus.</p>`, x.id && ['fin_limits', 'id', x.id]),
  economia: x => abrir(x.id ? 'Editar economia' : 'Nova meta de economia', 'economia', `${oculto(x)}${texto('Para quê?', 'title', x.title, 'Viagem, reserva…')}${valor('Quanto quer juntar', 'target', x.target)}${campo('Até quando (opcional)', `<input type="date" name="deadline" value="${x.deadline ?? ''}">`)}${casa(x, x.id)}`, x.id && ['fin_savings', 'id', x.id]),
  guardar: (s, tirar) => abrir(tirar ? 'Retirar dinheiro' : 'Guardar dinheiro', 'guardar', `<input type="hidden" name="saving_id" value="${s.id}"><input type="hidden" name="tirar" value="${tirar ? 1 : ''}"><p class="nota">${esc(s.title)}: ${rs(guardado(E, s.id))} guardados</p><div class="duplo">${valor('Valor', 'amount')}${campo('Dia', `<input type="date" name="date" value="${hoje()}" required>`)}</div>`),
}
function ajustarForm() {
  const f = $('form', janela), e = f?.elements, bloco = f && $('[data-cartao]', f)
  if (!bloco) return
  const c = E.cartoes.find(x => x.id === e.card_id.value)
  bloco.hidden = !c
  if (!c || !e.date.value) return
  let n = 1, de = 1
  if (e.parts) {
    n = Number(e.parts.value); de = Math.min(n, Number(e.de.value) || 1)
    if (e.de.length !== n) e.de.innerHTML = opcoes(Array.from({ length: n }, (_, i) => [i + 1, `${i + 1} de ${n}`]), de)
    $('[data-parcelado]', f).hidden = n === 1
  }
  let quanto = ''
  try { const p = parcelar(lerValor(e.amount.value), n, de); if (n > 1) quanto = `${p.length}x de ${rs(p.at(-1).valor)}. ` } catch { /* valor ainda incompleto */ }
  $('[data-dica]', f).textContent = `${quanto}${n > 1 ? 'Primeira parcela' : 'Entra'} na fatura de ${nomeMes(faturaDe(e.date.value, c), { month: 'long', year: 'numeric' })}.${de > 1 ? ' Coloque o dia da parcela em que está agora, não o da compra.' : ''}`
}

// ---------- ações ----------
const doBanco = id => { const g = grupos(E.banco).find(x => x.id === id); if (!g) throw new Error('Esta compra já foi conferida. Atualize a tela.'); return g }
async function lancar(x, s) {
  if (x.account === 'cartao' && !s.card_id) throw new Error(E.cartoes.length ? 'Escolha o cartão' : 'Cadastre o cartão primeiro, na aba Cartões')
  await api.lancar({ desvio: 0, extra: false, ids: x.ids, ...s, card_id: x.account === 'cartao' ? s.card_id : null })
  if (x.account === 'cartao') sincronizar()
}
// Este lançamento com as parcelas dele e, se a pessoa quiser, os outros com o mesmo nome.
function escolhidos(b) {
  const x = E.lancamentos.find(l => l.id === b.dataset.id), todos = b.dataset.todos || (janela.open && $('[name=todos]', janela)?.checked)
  if (!x) throw new Error('Este item não existe mais. Atualize a tela.')
  return (todos ? doMesmoNome(E, x) : E.lancamentos.filter(l => l.id === x.id || (x.group_id && l.group_id === x.group_id))).map(l => l.id)
}
let lendo = false
async function lerBanco(aviso) {
  if (lendo || !E.ligado) return
  lendo = true
  try { await api.banco(); const n = janela.open ? 0 : await recarregar(); if (aviso) avisar(n ? `${n} ${n > 1 ? 'lançamentos novos' : 'lançamento novo'}` : 'Nada novo no banco') } finally { lendo = false }
}
const lerSeVelho = () => { if (E.ligado && !(Date.now() - Date.parse(E.ligado.synced_at) < 6 * 36e5)) lerBanco().catch(e => console.warn(e)) }
const LISTA = { lancamento: 'lancamentos', conta: 'contas', cartao: 'cartoes', limite: 'limites', economia: 'economias', prevista: 'previsoes', divida: 'dividas', orcamento: 'orcamentos', parte: 'parteDividas' }
const acoes = {
  'ligar-tranca': async () => { await ligarTranca('Finanças da casa'); desenhar(); avisar('Face ID ligado neste app') },
  'desligar-tranca': () => { desligarTranca(); desenhar() },
  detalhe: b => { E.filtro = b.dataset.v; E.aba = 'analitico'; desenhar(); scrollTo(0, 0) },
  aba: b => { E.aba = b.dataset.v; E.filtro = ''; E.tirado = null; desenhar(); scrollTo(0, 0) },
  ver: b => { E[b.dataset.k] = b.dataset.v; desenhar() },
  mes: b => { E.mes = somarMes(E.mes, Number(b.dataset.v)); E.tirado = null; desenhar() },
  tema: b => { tema.mudar(b.dataset.k, b.dataset.v); desenhar() },
  fechar: () => janela.close(),
  trocar: async () => { api.trocar(); E.eu = await api.sessao(); await recarregar() },
  sair: async () => { await api.sair?.(); location.reload() },
  criar: () => {
    janela.innerHTML = `<form><h2>Adicionar<button type="button" data-a="fechar" aria-label="Fechar">×</button></h2><div class="criar">${[['gasto', 'gasto', 'Gasto'], ['entrada', 'entrada', 'Entrada de dinheiro'], ['conta', 'contas', 'Conta a pagar'], ['cartao', 'cartoes', 'Cartão'], ['prevista', 'entrada', 'Entrada de todo mês'], ['divida', 'planos', 'Dívida'], ['orcamento', 'orcamento', 'Item no orçamento'], ['economia', 'planos', 'Meta de economia']].map(([v, i, n]) => `<button type="button" data-a="nova" data-v="${v}">${icone(i)}${n}</button>`).join('')}</div></form>`
    janela.showModal()
  },
  nova: b => {
    const v = b.dataset.v
    if (v === 'gasto' || v === 'entrada') return formularios.lancamento({ kind: v })
    if (v === 'guardar' || v === 'retirar') return formularios.guardar(E.economias.find(s => s.id === b.dataset.id), v === 'retirar')
    formularios[v]({})
  },
  editar: b => formularios[b.dataset.t](E[LISTA[b.dataset.t]].find(x => x.id === b.dataset.id)),
  conferir: b => formularios.conferir(doBanco(b.dataset.id)),
  aceitar: async b => {
    const x = doBanco(b.dataset.id), s = sugestao(E, x)
    if (x.account === 'cartao') s.card_id = cartaoDe(E, x)
    if (x.account === 'cartao' && !s.card_id && E.cartoes.length) return formularios.conferir(x)
    b.disabled = true
    try { await lancar(x, s) } catch (e) { b.disabled = false; throw e }
    await recarregar()
  },
  // Trocar a categoria ou ocultar sem abrir o lançamento inteiro.
  rapido: b => {
    const x = E.lancamentos.find(l => l.id === b.dataset.id), outros = doMesmoNome(E, x).filter(l => l.id !== x.id && !(x.group_id && l.group_id === x.group_id)).length
    const falta = semLugar(E, x), hora = origem(E, x)?.hour
    janela.innerHTML = `<form><h2>${esc(x.title)}<button type="button" data-a="fechar" aria-label="Fechar">×</button></h2><p class="nota">${fmt(x.date, { day: 'numeric', month: 'long' })}${hora ? ` às ${hora}` : ''} · ${rs(cent(x.amount))} · hoje em ${esc(x.category)}</p>
      ${outros ? `<label class="chave"><input type="checkbox" name="todos" checked><span>Valer para todos com este nome<small>Mais ${outros} em ${esc(x.category)}. Desmarcado, muda só este.</small></span></label>` : ''}
      ${falta ? `${campoLugar()}<button type="button" class="principal largo" data-a="lugar" data-id="${x.id}">Salvar lugar</button><p class="nota">Ou toque na categoria para salvar os dois.</p>` : ''}${botoesCategoria(x)}${x.kind === 'gasto' ? `<button type="button" class="largo" data-a="ocultar" data-id="${x.id}">Ocultar da conta do mês</button><p class="nota">Oculto, sai da conta do mês e do “Faltou no mês”. Nada é apagado.</p>` : ''}${x.kind === 'entrada' && x.owner_id === E.eu.id ? `<button type="button" class="largo" data-a="repetir" data-id="${x.id}">Repete todo mês</button>` : ''}<button type="button" class="largo" data-a="editar" data-t="lancamento" data-id="${x.id}">Editar tudo</button></form>`
    janela.showModal(); $(`[data-v="${CSS.escape(x.category)}"]`, janela)?.setAttribute('aria-pressed', 'true')
  },
  lugar: async b => {
    const title = lugarEscrito(b), x = E.lancamentos.find(l => l.id === b.dataset.id)
    if (!title) throw new Error('Escreva onde foi a compra')
    const category = x.category === 'Outros' && categoriaDoLugar(E, title)
    await api.ajustar([x.id], { title, ...category && { category } })
    janela.close(); await recarregar(); avisar(category ? `${title}, em ${category}` : title)
  },
  'nova-categoria': async b => {
    const title = lugarEscrito(b), x = E.lancamentos.find(l => l.id === b.dataset.id)
    if (title) { await api.ajustar([x.id], { title }); x.title = title }
    const todos = b.dataset.todos || $('[name=todos]', janela)?.checked
    abrir('Nova categoria', 'categoria', `${oculto(x)}<input type="hidden" name="valer" value="${todos ? 1 : ''}"><p class="nota">Para ${esc(x.title)}. Depois ela aparece nas outras listas de ${x.kind === 'entrada' ? 'entradas' : 'gastos'}.</p>${texto('Nome da categoria', 'name', '')}`)
    $('[name=name]', janela).focus()
  },
  categoria: async b => { const l = escolhidos(b), title = lugarEscrito(b); await api.ajustar(l, { category: b.dataset.v, ...title && { title } }); janela.close(); await recarregar(); avisar(`${b.dataset.v}${l.length > 1 ? `, em ${l.length} lançamentos` : ''}`) },
  ocultar: async b => { const l = escolhidos(b); await api.ajustar(l, { hidden: true }); janela.close(); await recarregar(); avisar(`${l.length > 1 ? `${l.length} ocultos` : 'Oculto'}. Para desfazer, veja Ocultos no fim do Extrato.`) },
  repetir: b => {
    const x = E.lancamentos.find(l => l.id === b.dataset.id), nome = chave(E.banco.find(k => k.entry_id === x.id)?.title ?? x.title).slice(0, 60), ja = E.previsoes.find(p => p.owner_id === x.owner_id && nome.includes(p.match))
    formularios.prevista(ja ?? { title: x.title, category: x.category, amount: x.amount, due_day: Number(x.date.slice(8)), shared: x.shared, match: nome })
  },
  'pagar-divida': async b => {
    if (!b.dataset.certeza) { b.dataset.certeza = 1; b.textContent = 'Toque de novo para confirmar'; return }
    const x = E.dividas.find(k => k.id === b.dataset.id)
    // Parcela paga leva a data para o mês seguinte.
    await api.mudar('fin_debts', { id: x.id }, { paid_parts: x.paid_parts + 1, ...x.due_month && x.paid_parts + 1 < x.parts && { due_month: somarMes(x.due_month, 1) } })
    await recarregar(); avisar('Pagamento marcado')
  },
  'montar-orcamento': async b => {
    b.disabled = true; b.textContent = `Lendo ${nomeMes(b.dataset.v)} no banco…`
    try { const { itens } = await api.banco({ acao: 'orcamento', mes: b.dataset.v }); await recarregar(); avisar(itens ? `${itens} itens no orçamento` : 'Não achei gastos nesse mês') } finally { if (b.isConnected) desenhar() }
  },
  'abrir-todas': b => { E.abertas = new Set(b.dataset.v ? orcamento(E, E.mes, E.quem, mesDe(hoje())).categorias.map(c => c.nome) : []); desenhar() },
  fixar: async b => {
    const x = noOrcamento(E, b.dataset.id), fixo = !x.last_month
    b.disabled = true
    try { await api.mudar('fin_budget', { id: x.id }, { last_month: fixo ? E.mes : null }) } catch (e) { b.disabled = false; throw e }
    await recarregar(); avisar(fixo ? `${x.title} vale só até ${nomeMes(E.mes)}` : `${x.title} fixo todo mês`)
  },
  // Sai deste mês em diante e continua nos meses passados. O que só começou neste mês é apagado.
  tirar: async b => {
    const x = noOrcamento(E, b.dataset.id), fim = tirarDe(x, E.mes)
    if (!fim && !b.dataset.certeza) { b.dataset.certeza = 1; b.textContent = 'Apagar?'; return }
    b.disabled = true
    try { await (fim ? api.mudar('fin_budget', { id: x.id }, { last_month: fim }) : api.apagar('fin_budget', { id: x.id })) } catch (e) { b.disabled = false; throw e }
    E.tirado = fim ? { id: x.id, title: x.title, last_month: x.last_month } : null
    await recarregar(); if (!fim) avisar(`${x.title} apagado`)
  },
  desfazer: async () => { const t = E.tirado; await api.mudar('fin_budget', { id: t.id }, { last_month: t.last_month }); E.tirado = null; await recarregar(); avisar(`${t.title} voltou`) },
  'lancar-item': b => { const x = E.orcamentos.find(k => k.id === b.dataset.id); formularios.lancamento({ kind: 'gasto', title: x.title, category: x.category, amount: x.amount, shared: x.shared }) },
  mostrar: async b => { await api.ajustar(escolhidos(b), { hidden: false }); await recarregar() },
  pular: b => { E.puladas.add(b.dataset.v); desenhar() },
  rever: () => { E.puladas.clear(); desenhar() },
  vagas: async () => { await api.ajustar(duvidas(E).filter(q => q.vago).flatMap(q => q.lista.map(e => e.id)), { category: 'Outros' }); await recarregar() },
  ignorar: async b => { await api.marcar(doBanco(b.dataset.id).ids, { ignored: true }); janela.close(); await recarregar() },
  voltar: async b => { await api.marcar([b.dataset.id], { ignored: false }); await recarregar() },
  'e-o-mesmo': async b => {
    // Numa compra parcelada, cada parcela do banco encontra a parcela lançada à mão.
    const x = doBanco(b.dataset.id), l = E.lancamentos.find(e => e.id === b.dataset.e)
    for (const k of E.banco.filter(i => x.ids.includes(i.id))) {
      const par = k.id === x.id ? l : l.group_id && E.lancamentos.find(e => e.group_id === l.group_id && e.part === k.part)
      if (par) await api.marcar([k.id], { entry_id: par.id })
    }
    janela.close(); await recarregar()
  },
  atualizar: async b => {
    b.disabled = true; b.textContent = E.ligado ? 'Lendo o banco…' : 'Atualizando…'
    try { if (E.ligado) await lerBanco(true); else { await recarregar(); avisar('Tudo atualizado') } } finally { if (b.isConnected) desenhar() }
  },
  'ler-banco': async b => { b.disabled = true; b.textContent = 'Lendo o banco…'; try { await lerBanco(true) } finally { if (b.isConnected) desenhar() } },
  avisos: async b => {
    // O iPhone só mostra o pedido se ele vier direto do toque.
    const deixou = await Notification.requestPermission()
    if (deixou !== 'granted') throw new Error('Os avisos estão bloqueados. Libere nos Ajustes do celular, em Notificações, Finanças.')
    b.disabled = true
    try {
      const { chave: k } = await api.banco({ acao: 'chave-aviso' }), reg = await navigator.serviceWorker.ready
      const bytes = Uint8Array.from(atob(k.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
      const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
      const r = await api.banco({ acao: 'ligar-aviso', sub: sub.toJSON() })
      E.avisos = true; desenhar(); avisar(r.avisos ? 'Avisos ligados. Mandei um de teste.' : 'Avisos ligados, mas o teste não chegou.', !r.avisos)
    } finally { b.disabled = false }
  },
  'parar-avisos': async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
    if (sub) { await api.banco({ acao: 'desligar-aviso', endpoint: sub.endpoint }); await sub.unsubscribe() }
    E.avisos = false; desenhar(); avisar('Avisos desligados neste aparelho')
  },
  'mais-banco': () => formularios.maisBanco(),
  'ligar-banco': () => formularios.banco(),
  'desligar-banco': async b => {
    if (!b.dataset.certeza) { b.dataset.certeza = 1; b.textContent = 'Toque de novo para desligar'; return }
    b.disabled = true
    try { await api.banco({ acao: 'desligar' }) } catch (e) { b.disabled = false; throw e }
    await recarregar(); avisar('Banco desligado')
  },
  apagar: async b => {
    if (!b.dataset.certeza) { b.dataset.certeza = 1; b.textContent = 'Toque de novo para apagar'; return }
    await api.apagar(b.dataset.t, { [b.dataset.c]: b.dataset.id }); janela.close(); await recarregar(); if (!['fin_limits', 'fin_rules', 'fin_incomes', 'fin_debts', 'fin_budget', 'fin_debt_share'].includes(b.dataset.t)) sincronizar()
  },
}
const reais = c => c / 100, dividir = e => e.shared ? { shared: e.shared.checked } : {}
const gravar = async (t, id, x) => id ? api.mudar(t, { id }, x) : api.criar(t, x)
const lugarEscrito = b => $('[name=lugar]', b.closest('form, section'))?.value.trim().replace(/\s+/g, ' ')
const envios = {
  categoria: async d => {
    const x = E.lancamentos.find(l => l.id === d.id), nome = d.name.trim().replace(/\s+/g, ' ')
    if (!nome) throw new Error('Escreva o nome da categoria')
    // "mercado" e "Mercado" são a mesma.
    const c = categoriasDe(x.kind).find(k => k.toLowerCase() === nome.toLowerCase()) ?? nome, l = escolhidos({ dataset: { id: d.id, todos: d.valer } })
    await api.ajustar(l, { category: c }); avisar(`${c}${l.length > 1 ? `, em ${l.length} lançamentos` : ''}`)
  },
  conferir: async (d, e) => {
    const x = doBanco(d.id), trecho = chave(d.trecho), r = { category: d.category, shared: e.shared.checked }
    if (e.sempre.checked && trecho.length < 3) throw new Error('Na regra, escreva pelo menos 3 letras do nome')
    await lancar(x, { title: d.title.trim(), ...r, card_id: d.card_id || null, desvio: Number(d.desvio ?? 0), extra: !!e.extra?.checked })
    if (!e.sempre.checked) return
    const igual = E.regras.find(k => k.kind === x.kind && k.match === trecho)
    await (igual ? api.mudar('fin_rules', { id: igual.id }, r) : api.criar('fin_rules', { kind: x.kind, match: trecho, ...r }))
    if (e.antigos.checked) for (const l of jaLancados(E, x.kind, trecho)) if (l.category !== d.category) await api.mudar('fin_entries', { id: l.id }, { category: d.category })
  },
  banco: async d => {
    const r = await api.banco({ acao: 'ligar', client_id: d.client_id, client_secret: d.client_secret, itens: d.itens })
    if (!r.conectado) throw new Error('Ligar o banco pelo app ainda não está ativo no servidor')
    janela.innerHTML = '' // não deixa as chaves na tela escondida
    avisar('Banco ligado. As compras são lançadas sozinhas.')
  },
  'mais-banco': async d => {
    await api.banco({ acao: 'adicionar', itens: d.itens })
    avisar('Banco adicionado. As compras são lançadas sozinhas.')
  },
  entrar: d => api.entrar(d.email, d.senha),
  lancamento: async (d, e) => {
    const x = E.lancamentos.find(l => l.id === d.id), base = { title: d.title.trim(), ...d.category && { category: d.category }, ...e.extra && { extra: e.extra.checked }, ...dividir(e) }
    if (x?.parts > 1) await api.mudar('fin_entries', { group_id: x.group_id }, base)
    else {
      const v = lerValor(d.amount), c = E.cartoes.find(k => k.id === d.card_id)
      // Pagamento de conta continua no mês da conta, mesmo se foi pago depois.
      const mes = x?.bill_id ? x.month : c ? faturaDe(d.date, c) : x?.card_id && !e.card_id ? x.month : somarMes(mesDe(d.date), Number(d.desvio ?? 0))
      if (x) await api.mudar('fin_entries', { id: x.id }, { ...base, amount: reais(x.amount < 0 ? -v : v), date: d.date, month: mes, ...e.card_id && { card_id: c?.id ?? null } })
      else {
        const n = c ? Number(d.parts) : 1, grupo = n > 1 ? crypto.randomUUID() : null
        await api.criar('fin_entries', parcelar(v, n, c && n > 1 ? Number(d.de) : 1).map((p, i) => ({ ...base, kind: d.kind, amount: reais(p.valor), date: d.date, month: somarMes(mes, i), card_id: c?.id ?? null, group_id: grupo, part: p.part, parts: n })))
        E.mes = mes; E.quem = 'tudo'
        if (c && mes !== mesDe(hoje())) avisar(`Entrou na fatura de ${nomeMes(mes)}`)
      }
    }
    if (x && d.category) await api.ajustar(E.lancamentos.filter(l => l.id === x.id || (x.group_id && l.group_id === x.group_id)).map(l => l.id), { category: d.category })
    if (d.card_id || x?.card_id) sincronizar()
  },
  prevista: async (d, e) => {
    const x = E.previsoes.find(p => p.id === d.id), title = d.title.trim(), doNome = chave(title).slice(0, 60), match = d.match && !(x && x.match === chave(x.title).slice(0, 60)) ? d.match : doNome
    if (match.length < 3) throw new Error('Escreva pelo menos 3 letras no nome')
    await gravar('fin_incomes', d.id, { title, category: d.category, amount: reais(lerValor(d.amount)), due_day: Number(d.due_day), match, ...dividir(e) })
  },
  divida: async (d, e) => {
    const parts = Number(d.parts), paid_parts = Number(d.paid_parts), due_month = d.due_month ? d.due_month.slice(0, 7) + '-01' : null
    if (paid_parts > parts) throw new Error('As parcelas pagas passaram do total de parcelas')
    if (due_month && !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(due_month)) throw new Error('Confira o mês. Exemplo: 2027-03')
    await gravar('fin_debts', d.id, { title: d.title.trim(), full_amount: reais(lerValor(d.full_amount)), settle_amount: d.settle_amount.trim() ? reais(lerValor(d.settle_amount)) : null, parts, paid_parts, due_month, due_day: due_month && d.due_day ? Number(d.due_day) : null,
      position: Number(d.position), how: d.how.trim(), status: d.status.trim(), note: d.note.trim(), ...dividir(e) })
  },
  parte: async d => {
    const percent = Number(d.percent.replace('%', '').replace(',', '.'))
    if (!(percent >= 0.1 && percent <= 100)) throw new Error('Escreva um percentual entre 0,1 e 100')
    await gravar('fin_debt_share', d.id, { percent: Math.round(percent * 10) / 10 })
  },
  orcamento: async (d, e) => {
    const x = E.orcamentos.find(k => k.id === d.id), ini = x?.first_month ?? E.mes
    // Mantém o fim já marcado (a última parcela, por exemplo) se a pessoa não mexeu nele.
    const last_month = x?.last_month && x.last_month !== x.first_month && d.repete === 'fim' && !e.repete.dataset.mexeu ? x.last_month : fimDe(d, ini)
    await gravar('fin_budget', d.id, { title: d.title.trim(), category: d.category, amount: reais(lerValor(d.amount)), note: d.note.trim(), last_month, ...x ? {} : { first_month: ini }, ...dividir(e) })
    E.abertas.add(d.category)
  },
  conta: async (d, e) => {
    const x = E.contas.find(c => c.id === d.id), ini = x?.first_month ?? E.mes
    await gravar('fin_bills', d.id, { title: d.title.trim(), category: d.category, amount: reais(lerValor(d.amount)), due_day: Number(d.due_day), remind_days: d.remind_days === '' ? null : Number(d.remind_days), first_month: ini,
      last_month: fimDe(d, ini), ...dividir(e) }); sincronizar()
  },
  cartao: async (d, e) => { await gravar('fin_cards', d.id, { name: d.name.trim(), closing_day: Number(d.closing_day), due_day: Number(d.due_day), remind_days: d.remind_days === '' ? null : Number(d.remind_days), ...dividir(e) }); sincronizar() },
  limite: (d, e) => gravar('fin_limits', d.id, { category: d.category, amount: reais(lerValor(d.amount)), ...dividir(e) }),
  economia: (d, e) => gravar('fin_savings', d.id, { title: d.title.trim(), target: reais(lerValor(d.target)), deadline: d.deadline || null, ...dividir(e) }),
  guardar: async d => {
    const s = E.economias.find(k => k.id === d.saving_id), v = lerValor(d.amount)
    if (d.tirar && v > guardado(E, s.id)) throw new Error('Não há tudo isso guardado')
    await api.criar('fin_entries', { kind: 'guardar', title: s.title, category: 'Economia', amount: reais(d.tirar ? -v : v), date: d.date, month: mesDe(d.date), saving_id: s.id })
  },
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]')
  if (!b || b.disabled) return
  try { await acoes[b.dataset.a](b) } catch (e) { erro(e) }
})
document.addEventListener('submit', async ev => {
  ev.preventDefault()
  const f = ev.target, b = $('button.principal', f)
  if (!b || b.disabled) return
  const antigo = $('.erro-form', f); if (antigo) antigo.hidden = true
  b.disabled = true
  try { await envios[f.dataset.f](Object.fromEntries(new FormData(f)), f.elements); if (f.dataset.f !== 'entrar') { janela.close(); await recarregar() } } catch (e) { erro(e) } finally { b.disabled = false }
})
document.addEventListener('toggle', ev => { const c = ev.target.dataset?.categoria; if (c) E.abertas[ev.target.open ? 'add' : 'delete'](c) }, true)
document.addEventListener('input', ev => { if (janela.contains(ev.target)) ajustarForm() })
document.addEventListener('change', async ev => {
  const i = ev.target, id = i.dataset.id
  if (i.name === 'repete') i.dataset.mexeu = 1
  if ('filtro' in i.dataset) { E.filtro = i.value; return desenhar() }
  if (i.dataset.fonte) {
    const f = i.dataset.fonte, l = (E.ligado.hidden ?? []).filter(x => x !== f)
    i.disabled = true
    try { await api.ocultar(E.eu.id, i.checked ? l : [...l, f]) } catch (e) { erro(e) }
    return recarregar().catch(erro)
  }
  if (!i.dataset.pagar) return
  i.disabled = true
  try {
    if (i.dataset.pagar === 'fatura') await (i.checked ? api.criar('fin_invoices', { card_id: id, month: E.mes, paid_on: hoje() }) : api.apagar('fin_invoices', { card_id: id, month: E.mes }))
    else if (i.checked) { const c = E.contas.find(x => x.id === id); await api.criar('fin_entries', { kind: 'gasto', title: c.title, category: c.category, amount: c.amount, date: hoje(), month: E.mes, bill_id: id }) }
    else await api.apagar('fin_entries', { bill_id: id, month: E.mes })
    sincronizar()
  } catch (e) { erro(e) }
  await recarregar().catch(erro)
})
janela.addEventListener('click', e => { if (e.target === janela) janela.close() })
document.addEventListener('visibilitychange', () => { if (!document.hidden && E.eu && !janela.open) recarregar().then(lerSeVelho).catch(erro) })

// ---------- início ----------
async function entrou(u) {
  if (E.eu?.id === u.id) return
  await pedirTranca()
  if (E.eu?.id === u.id) return
  E.eu = u
  try { await recarregar() } catch (e) { E.eu = null; throw e }
  lerSeVelho()
  if (podeAvisar() && !api.demo && Notification.permission === 'granted') navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(s => { E.avisos = !!s; if (E.aba === 'ajustes') desenhar() }).catch(console.warn)
}
vigiarTranca(async () => api.sair?.())
api.aoMudar((ev, u) => {
  if (ev === 'SIGNED_OUT') { aoSairDaConta(); return location.reload() }
  if ((ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') && u) entrou(u).catch(erro)
})
if ('serviceWorker' in navigator && !api.demo) navigator.serviceWorker.register('../sw.js').catch(console.warn)
api.sessao().then(u => u ? (api.demo ? entrou(u) : null) : telaEntrar()).catch(e => { telaEntrar(); erro(e) })
