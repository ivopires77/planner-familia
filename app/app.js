import { api } from './dados.js'
import { pedirTranca, vigiarTranca, aoSairDaConta, ligarTranca, desligarTranca, cartaoTranca } from './tranca.js'
import { semRede, esperarRede, guardarLogin } from './conexao.js'
import { iso, data, somar, hoje, idade, progresso, periodo, mover, concluida, comodos, partes, diasAte, prazoGeral, porComodo, doPeriodo, adiar, repeticoes, ateSugerido, aEscolher, resumir } from './datas.js'

const $ = (s, r = document) => r.querySelector(s)
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const fmt = (s, o) => data(s).toLocaleDateString('pt-BR', o)
const num = v => Number(v).toLocaleString('pt-BR')
const CORES = { azul: ['Azul', '#3450b2'], verde: ['Verde', '#2f6b4f'], roxo: ['Roxo', '#6b45b0'], rosa: ['Rosa', '#ad376c'], ambar: ['Âmbar', '#d9962b'] }
const tema = window.tema
const AREAS = { pessoal: 'Pessoal', casal: 'Casal', familia: 'Família', filhos: 'Filhos' }
const TRABALHOS = { rotina: 'Rotina', organizar: 'Organizar', limpeza: 'Limpeza', comprar: 'Comprar' }
const HORIZONTES = { semana: 'Semana', casa: 'Casa', mes: 'Mês', ano: 'Ano', longo: 'Longo prazo' }
const app = $('#app'), janela = $('#janela')

const E = { eu: null, aba: 'semana', para: 'eu', avisos: false, filtros: false, dia: hoje(), visao: 'mes', esfera: 'tudo', quem: 'todos', area: 'todas', ano: Number(hoje().slice(0, 4)), horizonte: null, comodo: null, comodoItem: '', refMeta: hoje(),
  familia: null, pessoas: [], filhos: [], metas: [], tarefas: [], listas: [], itens: [], compras: [], lista: null, ocupado: [], google: { conectado: false, eventos: [] },
  resumo: { visao: 'dia', eventos: [], estado: 'lendo' } }

try { const v = localStorage.getItem('agenda-visao'); if (['dia', 'semana', 'mes'].includes(v)) E.visao = v } catch { /* sem armazenamento: começa no mês */ }

const pessoa = id => id ? E.pessoas.find(p => p.user_id === id)?.name ?? 'Alguém' : 'Os dois'
const cor = id => id ? `p${E.pessoas.findIndex(p => p.user_id === id) + 1}` : 'p0'
const podeMeta = m => m.owner_id === E.eu.id || m.area !== 'pessoal'
const nomeMeta = m => m.room ? `${m.room}: ${m.title}` : m.title
const itemDaMeta = m => E.itens.find(i => i.goal_id === m.id)
// O Planejar é sempre de uma semana, seja qual for a visão da Agenda.
const visaoAtual = () => E.aba === 'planejar' ? 'semana' : E.visao
const podeTarefa = t => t.owner_id === E.eu.id || (!t.private && (!t.assignee_id || t.assignee_id === E.eu.id))

let relogio
function avisar(m, erro) {
  // Com a janela aberta, um aviso no rodapé ficaria escondido atrás dela.
  const dentro = erro && janela.open && $('.erro-form[role]', janela)
  if (dentro) { dentro.textContent = m; dentro.hidden = false; dentro.scrollIntoView({ block: 'center' }); return }
  const a = $('#aviso'); a.textContent = m; a.className = erro ? 'on erro' : 'on'
  clearTimeout(relogio); relogio = setTimeout(() => { a.className = '' }, erro ? 6000 : 3000)
}
const TRADUZ = [[/Invalid login credentials/i, 'E-mail ou senha incorretos'], [/Email not confirmed/i, 'Confirme seu e-mail pelo link que enviamos'],
  [/already registered/i, 'Este e-mail já tem conta. Use Entrar.'], [/Password should/i, 'Escolha uma senha mais forte, com pelo menos 8 caracteres'],
  [/rate limit|only request this after/i, 'Muitas tentativas. Espere um pouco e tente de novo.'], [/Failed to fetch|Load failed|NetworkError/i, 'Sem conexão com a internet'],
  [/signups not allowed/i, 'Novos cadastros estão fechados'], [/foreign key/i, 'Esta lista tem notas guardadas. Apague as compras dela primeiro.'],
  [/exceeded the maximum allowed size/i, 'O arquivo da nota passa de 10 MB'], [/mime type/i, 'Envie a nota como foto ou PDF']]
const erro = e => { console.error(e); avisar(TRADUZ.find(([r]) => r.test(e.message))?.[1] ?? e.message, true) }

// ---------- carregar ----------
async function recarregar() {
  Object.assign(E, await api.carregar())
  if (!E.familia) return telaFamilia()
  await Promise.all([carregarPeriodo(), E.aba === 'resumo' && carregarResumo()])
}
let pedido = 0
async function carregarPeriodo() {
  const n = ++pedido, { dias } = periodo(visaoAtual(), E.dia), s = dias[0], fim = data(somar(dias.at(-1), 1))
  const o = await api.ocupado(s, dias.at(-1))
  if (n !== pedido) return
  E.ocupado = o; E.google.eventos = []
  desenhar()
  try {
    const g = await api.agenda({ acao: 'eventos', de: data(s).toISOString(), ate: fim.toISOString() })
    if (n !== pedido) return
    E.google = g; redesenhar()
  } catch (e) { console.warn(e) }
}
// O Resumo é sempre de hoje, então lê o Google à parte do período aberto na Agenda. A grade do mês já inclui a semana inteira.
let pedidoResumo = 0
async function carregarResumo() {
  const n = ++pedidoResumo, { dias } = periodo('mes', hoje()), chegou = x => { if (n === pedidoResumo) { Object.assign(E.resumo, x); if (E.aba === 'resumo') desenhar() } }
  try {
    const g = await api.agenda({ acao: 'eventos', de: data(dias[0]).toISOString(), ate: data(somar(dias.at(-1), 1)).toISOString() })
    chegou({ eventos: g.eventos, estado: g.erro ? 'erro' : 'ok' })
  } catch (e) { console.warn(e); chegou({ estado: 'erro' }) }
}
let espera
function sincronizar() {
  clearTimeout(espera)
  espera = setTimeout(() => api.agenda({ acao: 'sincronizar' }).then(r => { if (r.erro) avisar(r.erro, true) })
    .catch(e => avisar(`Salvo no planner, mas a agenda não atualizou: ${e.message}`, true)), 800)
}

// ---------- telas ----------
const topo = (titulo, sub, filtros) => `<header><div><h1>${titulo}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="icones">${filtros == null ? '' : `<button data-a="filtros" aria-label="Filtros" aria-expanded="${E.filtros}">${icone('filtro')}${filtros ? `<span class="conta">${filtros}</span>` : ''}</button>`}
  <button data-a="aba" data-v="ajustes" aria-label="Ajustes" ${E.aba === 'ajustes' ? 'aria-current="page"' : ''}>${icone('ajustes')}</button></div></header>`
const telas = () => ({ resumo: telaResumo, semana: telaAgenda, planejar: telaPlanejar, metas: telaMetas, listas: telaListas, filhos: telaFilhos, ajustes: telaAjustes })[E.aba]()
// Enquanto a pessoa escreve, troca só as listas: refazer a tela apagaria o texto e fecharia o teclado.
const digitando = () => !!document.activeElement?.closest('.rapida') || [...document.querySelectorAll('.rapida input')].some(i => i.value)
function redesenhar() {
  if (!digitando()) return desenhar()
  const nova = document.createElement('template'); nova.innerHTML = telas()
  for (const s of ['header p', '.grade', '[data-lista]']) {
    const novas = nova.content.querySelectorAll(s)
    app.querySelectorAll(`main ${s}`).forEach((x, i) => { if (novas[i] && !x.contains(document.activeElement)) x.innerHTML = novas[i].innerHTML })
  }
}
function desenhar() {
  const aba = (k, n) => `<button data-a="aba" data-v="${k}" ${k === (E.aba === 'planejar' ? 'semana' : E.aba) ? 'aria-current="page"' : ''}>${icone(k)}<span>${n}</span></button>`
  app.innerHTML = `${api.demo ? `<div class="demo">Demonstração · vendo como <b>${esc(pessoa(E.eu.id))}</b> <button data-a="trocar">Trocar pessoa</button></div>` : ''}
    <main>${telas()}</main>
    <nav>${aba('resumo', 'Resumo')}${aba('semana', 'Agenda')}${aba('metas', 'Metas')}<button class="mais" data-a="criar" aria-label="Adicionar">${icone('mais')}</button>${aba('listas', 'Listas')}${aba('filhos', 'Filhos')}</nav>`
}
const icone = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${{
  resumo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12.5h8M8 16h4"/>',
  semana: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  metas: '<path d="M5 21V4M5 5h13l-3 4 3 4H5"/>', filhos: '<circle cx="12" cy="8" r="4"/><path d="M5 20c0-4 3-6 7-6s7 2 7 6"/>',
  listas: '<path d="M3 4h2l2.5 11h10L20 7H6"/><circle cx="9" cy="19" r="1.5"/><circle cx="16" cy="19" r="1.5"/>',
  filtro: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', mais: '<path d="M12 5v14M5 12h14"/>',
  voltar: '<path d="M15 6l-6 6 6 6"/>', casa: '<path d="M4 11l8-7 8 7M6 10v10h12V10"/>',
  banheiro: '<path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM7 12V6a2 2 0 0 1 4 0M7 19l-1 2M17 19l1 2"/>',
  cozinha: '<path d="M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM3 12h2M19 12h2M9 7V4M12 7V4M15 7V4"/>',
  quarto: '<path d="M3 19V6M3 15h18v4M21 15v-2a3 3 0 0 0-3-3h-8v5M6.5 12.5h.01"/>',
  sala: '<path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M3 12a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v6H3zM6 18v2M18 18v2"/>',
  porta: '<path d="M6 21V4h12v17M3 21h18M14.5 12.5h.01"/>',
  lavanderia: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="13" r="4.5"/><path d="M8 6.5h.01M11 6.5h.01"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.8 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.12l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0-1.17-2.8H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.12-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 2.8-1.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.9 1.12l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0 1.17 2.8H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  lixeira: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  cadeado: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>' }[k]}</svg>`
const filtro = (nome, ops) => `<div class="seg" role="group">${Object.entries(ops).map(([k, v]) => `<button data-a="filtro" data-c="${nome}" data-v="${k}" aria-pressed="${E[nome] === k}">${v}</button>`).join('')}</div>`

function itensDoDia(d, { ocupado, eventos } = { ocupado: E.ocupado, eventos: E.google.eventos }, { esfera, quem } = E) {
  const passa = t => (esfera === 'tudo' || t.sphere === esfera) && (quem === 'todos' || !t.assignee_id || t.assignee_id === E.eu.id)
  return [...E.tarefas.filter(t => t.date === d && passa(t)).map(t => ({ h: t.start_time ?? '', x: linhaTarefa(t), id: t.id, n: t.title, c: cor(t.assignee_id), feita: t.done, tarefa: true })),
    ...(quem === 'todos' && esfera === 'tudo' ? ocupado.filter(o => o.date === d).map(o => ({ h: o.start_time, n: 'Ocupado', c: cor(o.user_id), x: `<li class="item ocupado ${cor(o.user_id)}"><i></i><div><b>Ocupado</b><small>${hora(o)} · ${esc(pessoa(o.user_id))}</small></div></li>` })) : []),
    ...(esfera === 'tudo' ? eventos.filter(g => noDia(g, d)).map(g => ({ h: g.dia_todo ? '' : horaLocal(g.inicio), id: `${g.inicio} ${g.titulo}`, n: g.titulo, c: 'google', passou: g.dia_todo ? g.fim <= hoje() : new Date(g.fim) < new Date(), x: `<li class="item google"><i></i><div><b>${esc(g.titulo)}</b><small>${g.dia_todo ? 'Dia todo' : horaLocal(g.inicio)} · Google Agenda, só você vê</small></div></li>` })) : [])]
    .sort((x, y) => x.h.localeCompare(y.h))
}
const nomesDias = dias => `<div class="nomes" aria-hidden="true">${dias.slice(0, 7).map(d => `<span>${fmt(d, { weekday: 'short' }).replace('.', '')}</span>`).join('')}</div>`
function celula({ d, itens }, { de, ate, acao, marcado, semana }) {
  const limite = semana ? 12 : 3
  return `<button type="button" data-a="${acao}" data-v="${d}" aria-pressed="${d === marcado}" class="${d === hoje() ? 'hoje' : ''} ${d < de || d > ate ? 'fora' : ''}" aria-label="${fmt(d, { day: 'numeric', month: 'long' })}, ${itens.length ? `${itens.length} ${itens.length > 1 ? 'itens' : 'item'}` : 'livre'}"><b>${data(d).getDate()}</b>
    ${itens.slice(0, limite).map(x => `<span class="${x.c} ${x.feita ? 'feita' : ''}">${semana && x.h ? `<i>${x.h.slice(0, 5)}</i> ` : ''}${esc(x.n)}</span>`).join('')}${itens.length > limite ? `<small>+${itens.length - limite}</small>` : ''}</button>`
}
function telaAgenda() {
  const { de, ate, dias } = periodo(E.visao, E.dia), h = hoje(), porDia = dias.map(d => ({ d, itens: itensDoDia(d) })), semana = E.visao === 'semana'
  const nomes = { dia: ['Dia anterior', 'Próximo dia'], semana: ['Semana anterior', 'Próxima semana'], mes: ['Mês anterior', 'Próximo mês'] }[E.visao]
  const tarefas = porDia.filter(x => x.d >= de && x.d <= ate).flatMap(x => x.itens).filter(x => x.tarefa)
  const titulo = semana ? `${fmt(de, { day: 'numeric', month: 'short' })} a ${fmt(ate, { day: 'numeric', month: 'short' })}` : fmt(E.dia, { month: 'long', year: 'numeric' })
  return `${topo(titulo, tarefas.length ? `${tarefas.filter(t => t.feita).length} de ${tarefas.length} feitas` : 'Nada marcado', (E.esfera !== 'tudo') + (E.quem !== 'todos'))}
    <div class="barra-topo"><div class="seg" role="group" aria-label="Ver por">${Object.entries({ dia: 'Dia', semana: 'Semana', mes: 'Mês' }).map(([k, v]) => `<button data-a="visao" data-v="${k}" aria-pressed="${E.visao === k}">${v}</button>`).join('')}</div>
      <div class="setas"><button data-a="mover" data-v="-1" aria-label="${nomes[0]}">‹</button><button data-a="mover" data-v="0">Hoje</button><button data-a="mover" data-v="1" aria-label="${nomes[1]}">›</button></div></div>
    <button class="planejar" data-a="planejar">${icone('semana')}Planejar a semana</button>
    ${E.filtros ? `<div class="painel"><div><p>Tipo</p>${filtro('esfera', { tudo: 'Tudo', pessoal: 'Pessoal', profissional: 'Profissional' })}</div><div><p>De quem</p>${filtro('quem', { todos: 'Nós dois', eu: 'Só eu' })}</div></div>` : ''}
    <div class="agenda ${E.visao === 'dia' ? 'um' : ''}">${E.visao === 'dia' ? '' : `<div class="calendario ${semana ? 'sete' : ''}">${nomesDias(dias)}<div class="grade">${porDia.map(x => celula(x, { de, ate, acao: 'escolher-dia', marcado: E.dia, semana })).join('')}</div>
      <div class="legenda">${E.pessoas.map(p => `<span class="${cor(p.user_id)}">${esc(p.name)}</span>`).join('')}<span class="p0">Os dois</span></div></div>`}
      <section class="dia"><h2><span>${E.dia === h ? 'Hoje, ' : ''}${fmt(E.dia, { weekday: 'long', day: 'numeric', month: 'long' })}</span><button data-a="nova-tarefa" data-v="${E.dia}">+ Tarefa</button></h2>
        <div data-lista>${listaDoDia(E.dia)}</div>${rapida(E.dia)}</section></div>`
}
function listaDoDia(d) { const l = itensDoDia(d); return l.length ? `<ul>${l.map(x => x.x).join('')}</ul>` : '<p class="vazio">Dia livre</p>' }
// Escrever e tocar em Enter já marca no dia; o resto se ajusta depois, tocando na atividade.
const rapida = d => `<form class="rapida" data-f="rapida"><input type="hidden" name="date" value="${d}"><input name="title" maxlength="200" placeholder="O que fazer?" aria-label="Atividade para ${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}" autocomplete="off" enterkeyhint="done" required><button class="principal" aria-label="Adicionar">+</button></form>`
function telaPlanejar() {
  const { de, ate, dias } = periodo('semana', E.dia), h = hoje(), passados = dias.filter(d => d < h), futuros = dias.filter(d => d >= h), n = E.tarefas.filter(t => t.date >= de && t.date <= ate).length
  const dia = d => `<section class="cartao dia"><h2><span>${d === h ? 'Hoje, ' : d === somar(h, 1) ? 'Amanhã, ' : ''}${fmt(d, { weekday: 'long', day: 'numeric', month: 'short' })}</span></h2><div data-lista>${listaDoDia(d)}</div>${rapida(d)}</section>`
  const curtoMes = d => fmt(d, { day: 'numeric', month: 'short' })
  return `<header><div class="com-volta"><button data-a="aba" data-v="semana" aria-label="Voltar para a Agenda">${icone('voltar')}</button><div><h1>Planejar a semana</h1><p>${n ? `${n} ${n > 1 ? 'atividades' : 'atividade'}` : 'Nada marcado'}</p></div></div></header>
    <div class="barra-topo"><strong>${curtoMes(de)} a ${curtoMes(ate)}</strong><div class="setas"><button data-a="mover" data-v="-1" aria-label="Semana anterior">‹</button><button data-a="mover" data-v="0">Hoje</button><button data-a="mover" data-v="1" aria-label="Próxima semana">›</button></div></div>
    ${E.pessoas.length > 1 ? `<div class="barra-topo"><span>Quem vai fazer</span>${filtro('para', { eu: 'Eu', dois: 'Os dois' })}</div>` : ''}
    ${passados.length && futuros.length ? `<details class="passados"><summary>Dias que já passaram</summary>${passados.map(dia).join('')}</details>` : passados.map(dia).join('')}
    <div class="semana">${futuros.map(dia).join('')}</div>`
}
function telaResumo() {
  const h = hoje(), { visao, eventos, estado } = E.resumo
  const ver = v => { const { de, ate, dias } = periodo(v, h); return { de, ate, ...resumir(dias.filter(d => d >= de && d <= ate).map(d => ({ d, itens: itensDoDia(d, { ocupado: [], eventos }, { esfera: 'tudo', quem: 'eu' }) })), h) } }
  const r = { dia: ver('dia'), semana: ver('semana'), mes: ver('mes') }, atual = r[visao]
  const dias = v => `${fmt(r[v].de, { day: '2-digit', month: '2-digit' })} a ${fmt(r[v].ate, { day: '2-digit', month: '2-digit' })}`
  const quadro = (v, n, quando) => `<button data-a="resumo" data-v="${v}" aria-pressed="${v === visao}"><span>${n}</span><b>${r[v].total ? r[v].falta || '✓' : '–'}</b><small>${r[v].falta ? 'a fazer' : r[v].total ? 'Tudo feito' : 'Livre'}</small><small>${quando}</small></button>`
  const lista = l => `<ul>${l.map(x => x.x).join('')}</ul>`
  const comData = l => lista(l.map(x => ({ x: x.x.replace('<small>', `<small>${fmt(x.d, { weekday: 'short', day: 'numeric', month: 'short' })} · `) })))
  return `${topo('Resumo', 'Seus compromissos e tarefas')}
    <div class="resumo" role="group" aria-label="Ver por">${quadro('dia', 'Hoje', fmt(h, { day: '2-digit', month: '2-digit' }))}${quadro('semana', 'Semana', dias('semana'))}${quadro('mes', 'Mês', fmt(h, { month: 'long' }))}</div>
    ${estado === 'erro' ? '<p class="nota aviso-resumo">Não consegui ler o Google Agenda agora. O que está só lá não aparece aqui.</p>' : ''}
    ${atual.atrasadas.length ? `<section class="cartao dia"><h2><span>Ficou para trás</span></h2>${comData(atual.atrasadas)}</section>` : ''}
    ${atual.frente.map(({ d, itens }) => `<section class="cartao dia"><h2><span>${d === h ? 'Hoje, ' : d === somar(h, 1) ? 'Amanhã, ' : ''}${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}</span>${d === h ? `<button data-a="nova-tarefa" data-v="${d}">+ Tarefa</button>` : ''}</h2>${itens.length ? lista(itens) : '<p class="vazio">Dia livre</p>'}</section>`).join('')}
    ${visao !== 'dia' && atual.frente.length < 2 ? `<p class="vazio">Nada mais marcado até ${fmt(atual.ate, { weekday: 'long', day: 'numeric', month: 'long' })}.</p>` : ''}
    ${atual.passou.length ? `<details class="cartao dia"><summary>Já passou (${atual.passou.length})</summary>${comData(atual.passou)}</details>` : ''}`
}
const horaLocal = s => new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const noDia = (g, d) => g.dia_todo ? g.inicio <= d && d < g.fim : iso(new Date(g.inicio)) === d
const hora = t => t.start_time ? t.start_time.slice(0, 5) + (t.end_time ? `–${t.end_time.slice(0, 5)}` : '') : ''
function linhaTarefa(t) {
  const filho = E.filhos.find(f => f.id === t.child_id), meta = E.metas.find(m => m.id === t.goal_id), pode = podeTarefa(t)
  const marca = `<input type="checkbox" data-a="feita" data-id="${t.id}" ${t.done ? 'checked' : ''} ${pode ? '' : 'disabled'} aria-label="Concluir ${esc(t.title)}">`
  if (E.aba === 'planejar' && aEscolher(t) && pode && !t.done) return `<li class="item ${cor(t.assignee_id)}">${marca}<div class="vaga"><button class="corpo" data-a="tarefa" data-id="${t.id}"><b>${esc(t.slot)}</b><small>${esc([hora(t), pessoa(t.assignee_id)].filter(Boolean).join(' · '))}</small></button>
    <form class="rapida" data-f="vaga"><input type="hidden" name="id" value="${t.id}"><input name="title" maxlength="200" placeholder="O que vai ser desta vez?" aria-label="O que vai ser em ${esc(t.slot)}" autocomplete="off" enterkeyhint="done" required><button class="principal" aria-label="Escolher">✓</button></form></div></li>`
  const d = [aEscolher(t) ? 'Falta escolher o que fazer' : t.slot, hora(t), pessoa(t.assignee_id), t.sphere === 'profissional' ? 'Trabalho' : '', filho?.name, meta && `Meta: ${nomeMeta(meta)}`].filter(Boolean)
  return `<li class="item ${cor(t.assignee_id)} ${t.done ? 'feita' : ''}">${marca}
    <button class="corpo" data-a="tarefa" data-id="${t.id}"><b>${esc(t.title)}${t.private ? icone('cadeado') : ''}</b><small>${esc(d.join(' · '))}</small></button></li>`
}

const curto = d => fmt(d, { day: '2-digit', month: '2-digit' })
function cartaoMeta(m) {
  const p = progresso(m, E.tarefas), pai = E.metas.find(x => x.id === m.parent_id), filho = E.filhos.find(f => f.id === m.child_id)
  const passos = E.tarefas.filter(t => t.goal_id === m.id)
  const info = [m.area === 'pessoal' ? pessoa(m.owner_id) : AREAS[m.area], m.sphere === 'profissional' ? 'Profissional' : '', filho?.name, m.horizon === 'longo' ? `até ${m.year}` : m.due ? `até ${curto(m.due)}` : m.year < E.ano ? `Atrasada, era de ${m.year}` : ''].filter(Boolean)
  const v = m.target_value ? (m.unit === 'R$' ? `R$ ${num(m.current_value)} de R$ ${num(m.target_value)}` : `${num(m.current_value)} de ${num(m.target_value)} ${m.unit}`)
    : passos.length ? `${passos.filter(t => t.done).length} de ${passos.length} tarefas` : 'Sem tarefas ainda'
  return `<li class="meta ${m.done ? 'feita' : ''}"><button class="corpo" data-a="meta" data-id="${m.id}"><small>${esc(info.join(' · '))}</small><b>${esc(m.title)}${m.private ? icone('cadeado') : ''}</b>
    <span class="barra"><i style="width:${p}%"></i></span><small class="linha"><span>${m.done ? 'Conquistada!' : esc(v)}</span><span>${p}%</span></small>${pai ? `<small>Faz parte de: ${esc(pai.title)}</small>` : ''}</button>
    <div class="botoes"><button class="passo" data-a="passo" data-id="${m.id}">+ Pôr na agenda</button>${!m.done && podeMeta(m) ? `<button class="passo" data-a="postergar" data-id="${m.id}">Postergar</button>` : ''}</div></li>`
}
// O desenho do quadro vem do nome que a pessoa deu ao cômodo.
const desenhoDe = n => [[/banheiro|lavabo/i, 'banheiro'], [/cozinha|copa/i, 'cozinha'], [/quarto|su[ií]te|closet/i, 'quarto'], [/sala/i, 'sala'], [/lavanderia/i, 'lavanderia'], [/frente|varanda|quintal|garagem|[áa]rea/i, 'porta']].find(([r]) => r.test(n))?.[1] ?? 'casa'
const abasMetas = () => `<div class="barra-topo">${filtro('horizonte', HORIZONTES)}</div>`
// Com "limite", o prazo só aparece quando é diferente do prazo da casa toda.
function linhaCasa(m, limite) {
  const [nome, detalhe] = partes(m.title), pode = podeMeta(m), feita = concluida(m), item = itemDaMeta(m), passos = E.tarefas.filter(t => t.goal_id === m.id)
  const info = [m.room ? '' : m.area === 'pessoal' ? pessoa(m.owner_id) : AREAS[m.area], detalhe, m.target_value ? `${num(m.current_value)} de ${num(m.target_value)}` : passos.length ? `${passos.filter(t => t.done).length} de ${passos.length} tarefas` : '',
    item && !item.purchase_id ? `Na lista ${E.listas.find(l => l.id === item.list_id)?.name ?? 'de compras'}` : '', feita || !m.due ? '' : m.due < hoje() ? `Atrasada, era até ${curto(m.due)}` : m.due !== limite ? `até ${curto(m.due)}` : ''].filter(Boolean).join(' · ')
  return `<li class="item casa ${feita ? 'feita' : ''}">${m.target_value ? '' : `<input type="checkbox" data-a="meta-feita" data-id="${m.id}" ${feita ? 'checked' : ''} ${pode ? '' : 'disabled'} aria-label="Concluir ${esc(nome)}">`}
    <button class="corpo" data-a="meta" data-id="${m.id}"><b>${esc(nome)}${m.private ? icone('cadeado') : ''}</b>${info ? `<small>${esc(info)}</small>` : ''}${m.target_value ? `<span class="barra"><i style="width:${progresso(m, [])}%"></i></span>` : ''}</button>
    ${pode && !feita ? `<button class="adiar" data-a="postergar" data-id="${m.id}" aria-label="Postergar ${esc(nome)}">Adiar</button>` : ''}
    ${m.target_value ? `<button class="mais-um" data-a="mais-um" data-id="${m.id}" ${pode && !feita ? '' : 'disabled'} aria-label="${feita ? 'Completo' : 'Somar 1 em'} ${esc(nome)}">${feita ? '✓' : '+1'}</button>` : ''}</li>`
}
function telaCasa() {
  const cs = comodos(E.metas, Number(hoje().slice(0, 4))), c = E.comodo && (cs.find(x => x.nome === E.comodo) ?? { nome: E.comodo, itens: [], feitas: 0 }), todas = cs.flatMap(x => x.itens), limite = prazoGeral(todas), novo = '<button class="principal largo" data-a="novo-comodo">Novo cômodo</button>'
  if (c) return `<header><div class="com-volta"><button data-a="comodo" aria-label="Voltar para os cômodos">${icone('voltar')}</button><div><h1>${esc(c.nome)}</h1><p>${c.itens.length ? `${c.feitas} de ${c.itens.length} ${c.feitas === 1 ? 'feita' : 'feitas'}` : 'Nada aqui ainda'}</p></div></div></header>
    ${Object.entries(TRABALHOS).map(([k, n]) => [n, c.itens.filter(m => (m.target_value ? 'rotina' : m.kind) === k)]).filter(([, l]) => l.length).map(([n, l]) => `<section class="cartao trabalho"><h2>${n}</h2><ul>${l.map(m => linhaCasa(m, limite)).join('')}</ul></section>`).join('')}<button class="principal largo" data-a="nova-meta">Criar meta</button><button class="largo" data-a="nova-meta" data-v="comprar">Pôr na lista de compras</button>`
  const feitas = cs.reduce((n, x) => n + x.feitas, 0), dias = limite && diasAte(limite)
  return `${topo('Metas da casa', cs.length ? `${cs.length} ${cs.length > 1 ? 'cômodos' : 'cômodo'}` : '')}${abasMetas()}
    ${cs.length ? `<section class="geral"><p><b>${limite ? `Casa até ${curto(limite)}` : 'Casa toda'}</b><b>${feitas} de ${todas.length}</b></p><span class="barra"><i style="width:${Math.round(feitas / todas.length * 100)}%"></i></span>
      ${limite ? `<p><small>${dias > 1 ? `Faltam ${dias} dias` : dias === 1 ? 'Falta 1 dia' : dias === 0 ? 'O prazo é hoje' : 'O prazo já passou'}</small>${feitas < todas.length ? '<button data-a="postergar-casa">Postergar todas</button>' : ''}</p>` : ''}</section>
    <div class="quadros">${cs.map(x => { const f = x.itens.length - x.feitas; return `<button data-a="comodo" data-v="${esc(x.nome)}"><span class="anel" style="--p:${Math.round(x.feitas / x.itens.length * 100)}%"><span>${icone(desenhoDe(x.nome))}</span></span><b>${esc(x.nome)}</b><small>${f ? `${f > 1 ? 'Faltam' : 'Falta'} ${f}` : 'Tudo pronto'}</small></button>` }).join('')}</div>`
      : '<p class="vazio grande">Comece criando um cômodo, como Cozinha ou Quarto.</p>'}${novo}`
}
function telaPeriodo() {
  const semana = E.horizonte === 'semana', { de, ate, itens, atrasadas } = doPeriodo(E.metas, E.horizonte, E.refMeta), feitas = itens.filter(concluida).length
  const quando = semana ? `${fmt(de, { day: 'numeric', month: 'short' })} a ${fmt(ate, { day: 'numeric', month: 'short' })}` : fmt(de, { month: 'long', year: 'numeric' })
  const bloco = (n, l) => l.length ? `<section class="cartao trabalho"><h2>${n}</h2><ul>${l.map(m => linhaCasa(m)).join('')}</ul></section>` : ''
  return `${topo(semana ? 'Metas da semana' : 'Metas do mês', itens.length ? `${feitas} de ${itens.length} ${feitas === 1 ? 'feita' : 'feitas'}` : '')}${abasMetas()}
    <div class="barra-topo"><strong>${quando}</strong><div class="setas"><button data-a="ref-meta" data-v="-1" aria-label="${semana ? 'Semana anterior' : 'Mês anterior'}">‹</button><button data-a="ref-meta" data-v="0">Hoje</button><button data-a="ref-meta" data-v="1" aria-label="${semana ? 'Próxima semana' : 'Próximo mês'}">›</button></div></div>
    ${bloco('Atrasadas', atrasadas)}${bloco('Para fazer', itens.filter(m => !concluida(m)))}${bloco('Feitas', itens.filter(concluida))}
    ${itens.length + atrasadas.length ? '' : `<p class="vazio grande">Nenhuma meta ${semana ? 'nesta semana' : 'neste mês'} ainda.</p>`}<button class="principal largo" data-a="nova-meta">Criar meta</button>`
}
function telaMetas() {
  E.horizonte ??= 'casa'
  if (E.horizonte === 'casa') return telaCasa()
  if (E.horizonte !== 'ano' && E.horizonte !== 'longo') return telaPeriodo()
  const l = E.metas.filter(m => !m.room && m.horizon === E.horizonte && (E.horizonte === 'longo' || m.year === E.ano || (E.ano === Number(hoje().slice(0, 4)) && m.year < E.ano && progresso(m, E.tarefas) < 100)) && (E.area === 'todas' || m.area === E.area) && (E.esfera === 'tudo' || m.sphere === E.esfera))
  return `${topo('Metas', E.horizonte === 'longo' ? 'O que queremos construir' : `O que queremos em ${E.ano}`, (E.esfera !== 'tudo') + (E.area !== 'todas'))}
    ${abasMetas()}${E.horizonte === 'ano' ? `<div class="barra-topo"><div class="setas"><button data-a="ano" data-v="-1" aria-label="Ano anterior">‹</button><strong>${E.ano}</strong><button data-a="ano" data-v="1" aria-label="Próximo ano">›</button></div></div>` : ''}
    ${E.filtros ? `<div class="painel"><div><p>De quem</p>${filtro('area', { todas: 'Todas', ...AREAS })}</div><div><p>Tipo</p>${filtro('esfera', { tudo: 'Tudo', pessoal: 'Pessoal', profissional: 'Profissional' })}</div></div>` : ''}
    ${l.length ? `<ul class="metas">${l.map(cartaoMeta).join('')}</ul>` : '<p class="vazio grande">Nenhuma meta aqui ainda.</p>'}
    <button class="principal largo" data-a="nova-meta">Criar meta</button>`
}
const reais = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const lixeira = (t, id, nome) => `<button class="lixeira" data-a="apagar" data-t="${t}" data-id="${id}" aria-label="${esc(nome)}">${icone('lixeira')}</button>`
const listaAtual = () => E.listas.find(l => l.id === E.lista) ?? E.listas[0]
function telaListas() {
  const l = listaAtual(), falta = x => E.itens.filter(i => i.list_id === x.id && !i.purchase_id)
  const nova = '<button class="nova" data-a="nova-lista">+ Nova lista</button>', cabeca = topo('Listas', 'Compras e manutenções da casa')
  if (!l) return `${cabeca}<p class="vazio grande">Nenhuma lista ainda.</p>${nova}`
  const itens = falta(l), marcados = itens.filter(i => i.in_cart).length
  const compras = E.compras.filter(c => c.list_id === l.id).sort((a, b) => b.date.localeCompare(a.date))
  const linha = i => `<li class="item ${i.in_cart ? 'feita' : ''}"><input type="checkbox" data-a="no-carrinho" data-id="${i.id}" ${i.in_cart ? 'checked' : ''} aria-label="Marcar ${esc(i.title)}"><button class="corpo" data-a="item" data-id="${i.id}"><b>${esc(i.title)}</b><small>${esc(i.quantity)}</small></button>${lixeira('list_items', i.id, `Excluir ${i.title}`)}</li>`
  return `${cabeca}<div class="escolha">${E.listas.map(x => `<button data-a="lista" data-id="${x.id}" aria-pressed="${x.id === l.id}">${esc(x.name)}${x.private ? icone('cadeado') : ''} <small>${falta(x).length}</small></button>`).join('')}${nova}</div>
    <section class="cartao"><div class="titulo"><h2>${esc(l.name)}</h2><button data-a="editar-lista" data-id="${l.id}">Editar</button>${lixeira('lists', l.id, `Excluir a lista ${l.name}`)}</div>
      <form class="rapido" data-f="item"><input name="title" maxlength="120" placeholder="Adicionar item" aria-label="Item" autocomplete="off" required><input name="quantity" maxlength="40" placeholder="Qtd." aria-label="Quantidade ou detalhe" autocomplete="off"><button class="principal" aria-label="Adicionar">+</button>${l.home ? `<input class="onde" name="room" maxlength="40" list="comodos" placeholder="Cômodo (Cozinha, Quarto…)" aria-label="Cômodo" autocomplete="off" value="${esc(E.comodoItem)}">${listaComodos()}` : ''}</form>
      ${itens.length ? l.home ? porComodo(itens).map(([n, x]) => `<div class="trabalho"><h2>${esc(n || 'Sem cômodo')}</h2><ul>${x.map(linha).join('')}</ul></div>`).join('') : `<ul>${itens.map(linha).join('')}</ul>` : '<p class="vazio">Nada pendente nesta lista.</p>'}
      <button class="principal largo" data-a="finalizar" ${marcados ? '' : 'disabled'}>Finalizar com nota fiscal${marcados ? ` (${marcados})` : ''}</button>
      <p class="nota">${marcados ? 'Tenha a nota em mãos: sem ela não dá para finalizar.' : 'Marque o que já comprou ou resolveu para finalizar.'}</p></section>
    ${compras.length ? `<section class="cartao"><h2>Notas guardadas</h2><ul>${compras.map(c => `<li class="compra"><button class="corpo" data-a="compra" data-id="${c.id}"><b>${esc(c.store)} · ${reais(c.total)}</b><small>${fmt(c.date, { day: 'numeric', month: 'short', year: 'numeric' })} · ${esc(pessoa(c.owner_id))} · ${esc(E.itens.filter(i => i.purchase_id === c.id).map(i => i.title).join(', '))}</small></button></li>`).join('')}</ul></section>` : ''}`
}
// Sugestões ao digitar o cômodo: os que a família já usa, em metas ou compras.
const listaComodos = () => `<datalist id="comodos">${[...new Set([...E.metas, ...E.itens].map(x => x.room).filter(Boolean))].map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>`
async function recarregarListas() { Object.assign(E, await api.listas()); desenhar() }
function formLista(l) {
  abrir(l.id ? 'Editar lista' : 'Nova lista', 'lista', `<input type="hidden" name="id" value="${esc(l.id)}">${campo('Nome', `<input name="name" maxlength="40" value="${esc(l.name)}" placeholder="Farmácia, material escolar…" required>`)}
    ${!l.id || l.private ? `<label class="chave"><input type="checkbox" name="private" ${l.private ? 'checked' : ''}><span>Privada<small>Só você vê a lista e as notas dela</small></span></label>` : ''}`, { apagar: l.id && ['lists', l.id] })
}
function formItem(i) {
  abrir('Item', 'item-editar', `<input type="hidden" name="id" value="${i.id}">${campo('Item', `<input name="title" maxlength="120" value="${esc(i.title)}" required>`)}${campo('Quantidade ou detalhe', `<input name="quantity" maxlength="40" value="${esc(i.quantity)}">`)}${i.goal_id ? `<p class="nota">Este item veio de uma meta${i.room ? ` de ${esc(i.room)}` : ''}. Para mudar o nome ou o cômodo, abra a meta.</p>` : E.listas.find(l => l.id === i.list_id)?.home ? campo('Cômodo', `<input name="room" maxlength="40" list="comodos" autocomplete="off" value="${esc(i.room)}">${listaComodos()}`) : ''}`, { apagar: ['list_items', i.id] })
}
function formFinalizar(l = listaAtual(), itens = E.itens.filter(i => i.list_id === l.id && i.in_cart && !i.purchase_id)) {
  abrir('Finalizar compra', 'finalizar', `<input type="hidden" name="lista" value="${l.id}"><input type="hidden" name="itens" value="${itens.map(i => i.id).join()}">
    <p>${esc(itens.map(i => i.title).join(', '))}</p>
    ${campo('Nota fiscal (foto ou PDF, obrigatória)', '<input name="nota" type="file" accept="image/*,application/pdf" required>')}
    ${campo('Loja ou prestador', '<input name="loja" maxlength="80" required>')}
    <div class="duplo">${campo('Data', `<input name="data" type="date" max="${hoje()}" value="${hoje()}" required>`)}${campo('Valor total (R$)', '<input name="total" type="number" min="0" step="0.01" inputmode="decimal" required>')}</div>`)
}
// Reduz a foto antes de enviar; isso também remove a localização gravada pela câmera.
async function prepararNota(f) {
  if (!f?.size) throw new Error('A nota fiscal é obrigatória')
  if (f.type === 'application/pdf') { if (f.size > 10485760) throw new Error('O arquivo da nota passa de 10 MB'); return f }
  let img
  try { img = await createImageBitmap(f) } catch { throw new Error('Não consegui abrir essa foto. Tire outra ou envie em PDF.') }
  const k = Math.min(1, 2400 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height)
  const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .85))
  if (!b) throw new Error('Não consegui preparar essa foto. Tente enviar em PDF.')
  return b
}
async function verCompra(c) {
  const url = await api.verNota(c), itens = E.itens.filter(i => i.purchase_id === c.id)
  janela.innerHTML = `<form><h2>${esc(c.store)}<button type="button" data-a="fechar" aria-label="Fechar">×</button></h2><p>${reais(c.total)} · ${fmt(c.date, { dateStyle: 'long' })}</p>
    <ul class="comprados">${itens.map(i => `<li>${esc(i.title)} <small>${esc(i.quantity)}</small></li>`).join('')}</ul>
    ${c.receipt_path.endsWith('.pdf') ? '' : `<img class="foto" src="${esc(url)}" alt="Nota fiscal de ${esc(c.store)}">`}
    <p class="erro-form" role="alert" hidden></p><a class="botao" href="${esc(url)}" target="_blank" rel="noopener">Abrir nota</a><button type="button" class="perigo largo" data-a="apagar-compra" data-id="${c.id}">Apagar compra e nota</button></form>`
  if (!janela.open) janela.showModal()
}
function telaFilhos() {
  return `${topo('Filhos', 'Metas e compromissos de cada um')}
    ${E.filhos.map(f => {
      const ts = E.tarefas.filter(t => t.child_id === f.id && !t.done && t.date >= hoje()).slice(0, 5), ms = E.metas.filter(m => m.child_id === f.id && !m.done)
      return `<section class="filho"><h2><span>${esc(f.name)}<small>${f.birth_date ? idade(f.birth_date) : ''}</small></span><button data-a="filho" data-id="${f.id}">Editar</button></h2>
        ${f.notes ? `<p class="notas">${esc(f.notes)}</p>` : ''}
        <h3>Próximos compromissos</h3>${ts.length ? `<ul>${ts.map(t => linhaTarefa(t).replace('<small>', `<small>${fmt(t.date, { day: 'numeric', month: 'short' })} · `)).join('')}</ul>` : '<p class="vazio">Nada marcado</p>'}
        ${ms.length ? `<h3>Metas</h3><ul class="metas">${ms.map(cartaoMeta).join('')}</ul>` : ''}
        <div class="acoes"><button data-a="nova-tarefa" data-filho="${f.id}">+ Compromisso</button><button data-a="nova-meta" data-filho="${f.id}">+ Meta</button></div></section>`
    }).join('')}
    <button class="principal largo" data-a="filho">Adicionar filho</button>`
}
const podeAvisar = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const cartaoLembretes = () => `<section class="cartao"><h2>Lembretes no celular</h2>${E.avisos ? '<p>Ligados neste aparelho. Você é avisado antes de cada atividade e, às 21h, do que ficou sem fazer no dia.</p><button class="largo" data-a="parar-avisos">Desligar neste aparelho</button>'
  : podeAvisar() ? '<p>Receba um aviso antes de cada atividade e, às 21h, um lembrete do que ficou sem fazer no dia.</p><button class="principal largo" data-a="avisos">Ligar lembretes</button>'
  : '<p>No iPhone, os lembretes só funcionam com o app na Tela de Início. No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”. Depois abra o Planner pelo ícone e volte aqui.</p>'}</section>`
async function verAvisos() {
  if (api.demo || !podeAvisar() || Notification.permission !== 'granted') return
  const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  E.avisos = !!s && (await api.lembretes({ acao: 'estado', endpoint: s.endpoint })).ligado
  if (E.aba === 'ajustes') desenhar()
}
function telaAjustes() {
  return `${topo('Ajustes', esc(E.familia.name))}
    <section class="cartao"><h2>Aparência</h2><div class="cores" role="group" aria-label="Cor">${Object.entries(CORES).map(([k, [n, c]]) => `<button data-a="tema" data-c="cor" data-v="${k}" aria-pressed="${tema.cor === k}"><i style="background:${c}"></i>${n}</button>`).join('')}</div>
      <div class="seg" role="group" aria-label="Modo">${Object.entries({ claro: 'Claro', escuro: 'Escuro', auto: 'Automático' }).map(([k, n]) => `<button data-a="tema" data-c="modo" data-v="${k}" aria-pressed="${tema.modo === k}">${n}</button>`).join('')}</div>
      <p class="nota">Vale só para este aparelho. No automático, segue o modo claro ou escuro do celular.</p></section>
    ${cartaoTranca()}
    ${cartaoLembretes()}
    <section class="cartao"><h2>Google Agenda</h2><p>${E.google.conectado ? 'Conectada. Suas tarefas e as dos dois entram na sua agenda. Com os lembretes acima ligados, o Google não repete o aviso das tarefas.' : 'Conecte para ver suas tarefas também no Google Agenda. Cada um conecta a própria conta.'}</p>
      ${E.google.erro ? `<p class="erro-form">${esc(E.google.erro)}</p>` : ''}
      ${E.google.conectado ? '<div class="acoes"><button data-a="sincronizar">Atualizar agora</button><button data-a="desconectar">Desconectar</button></div>' : '<button class="principal" data-a="conectar">Conectar Google Agenda</button>'}
      <p class="nota">Itens privados também vão para a sua agenda. Se você compartilha sua agenda do Google com alguém que pode editá-la, essa pessoa consegue vê-los por lá.</p></section>
    <section class="cartao"><h2>Quem usa</h2><p>${E.pessoas.map(p => esc(p.name)).join(' e ')}</p>
      ${E.pessoas.length < 2 ? `<p>Código de convite para a outra pessoa:</p><p class="codigo">${esc(E.familia.invite_code)}</p>` : ''}
      <button data-a="nome">Mudar meu nome</button></section>
    ${api.demo ? '' : '<button class="largo" data-a="sair">Sair da conta</button>'}`
}

// ---------- entrada ----------
function telaEntrar(modo = 'entrar') {
  const t = { entrar: 'Entrar', cadastrar: 'Criar conta', recuperar: 'Enviar link', nova: 'Salvar senha' }
  app.innerHTML = `<main class="entrada"><img class="logo" src="logo.svg" alt="" width="88" height="88"><h1>Planner da família</h1><p>Metas e semana, juntos.</p><form data-f="${modo}">
    ${modo !== 'nova' ? '<label>E-mail<input name="email" type="email" autocomplete="email" required></label>' : ''}
    ${modo !== 'recuperar' ? `<label>${modo === 'nova' ? 'Nova senha' : 'Senha'}<input name="senha" type="password" minlength="8" autocomplete="${modo === 'entrar' ? 'current' : 'new'}-password" required></label>` : ''}
    <button class="principal">${t[modo]}</button></form>
    ${modo === 'entrar' ? '<button data-a="modo" data-v="cadastrar">Criar minha conta</button><button data-a="modo" data-v="recuperar">Esqueci a senha</button>' : modo !== 'nova' ? '<button data-a="modo" data-v="entrar">Já tenho conta</button>' : ''}</main>`
}
function telaFamilia() {
  app.innerHTML = `<main class="entrada"><h1>Quase lá</h1><p>Quem chega primeiro cria a família. A outra pessoa entra com o código.</p>
    <form data-f="familia"><label>Seu nome<input name="eu" maxlength="40" required></label><label>Nome da família<input name="nome" maxlength="80" required></label><button class="principal">Criar família</button></form>
    <form data-f="convite"><label>Seu nome<input name="eu" maxlength="40" required></label><label>Código de convite<input name="codigo" autocapitalize="characters" autocomplete="off" required></label><button>Entrar com código</button></form>
    <button data-a="sair">Sair da conta</button></main>`
}

// ---------- formulários ----------
const op = (v, n, s) => `<option value="${esc(v)}" ${String(v) === String(s ?? '') ? 'selected' : ''}>${esc(n)}</option>`
const campo = (n, html) => `<label>${n}${html}</label>`
function abrir(titulo, form, corpo, { apagar, travado, fim = '' } = {}) {
  janela.innerHTML = `<form data-f="${form}"><h2>${titulo}<button type="button" data-a="fechar" aria-label="Fechar">×</button></h2>
    ${travado ? '<p class="nota">Só quem criou pode alterar este item.</p>' : ''}<fieldset ${travado ? 'disabled' : ''}>${corpo}
    <p class="erro-form" role="alert" hidden></p>${travado ? '' : `<button class="principal largo">Salvar</button>${apagar ? `<button type="button" class="perigo largo" data-a="apagar" data-t="${apagar[0]}" data-id="${apagar[1]}">${apagar[2] ?? 'Apagar'}</button>` : ''}`}${fim}</fieldset></form>`
  if (!janela.open) janela.showModal()
  ajustarForm()
}
// Calendário do mês dentro da janela da tarefa: tocar no dia abre o resto do formulário.
const diaPorExtenso = d => fmt(d, { weekday: 'short', day: 'numeric', month: 'long' })
let escolha = null
function abrirCalendario(ref) {
  escolha = { ref, ocupado: E.ocupado, eventos: E.google.eventos }
  $('[data-resto]', janela).hidden = true
  irParaMes(ref)
}
function desenharCalendario() {
  const { de, ate, dias } = periodo('mes', escolha.ref), marcado = $('[name=date]', janela).value, c = $('[data-calendario]', janela)
  c.innerHTML = `<p class="nota">Toque no dia</p><div class="barra-topo"><h3 aria-live="polite">${fmt(escolha.ref, { month: 'long', year: 'numeric' })}</h3><div class="setas"><button type="button" data-a="mes-tarefa" data-v="-1" aria-label="Mês anterior">‹</button><button type="button" data-a="mes-tarefa" data-v="0">Hoje</button><button type="button" data-a="mes-tarefa" data-v="1" aria-label="Próximo mês">›</button></div></div>
    ${nomesDias(dias)}<div class="grade">${dias.map(d => celula({ d, itens: itensDoDia(d, escolha) }, { de, ate, acao: 'dia-tarefa', marcado })).join('')}</div>`
  c.hidden = false
}
function irParaMes(ref) {
  const atual = escolha, { dias } = periodo('mes', ref), carregados = periodo(visaoAtual(), E.dia).dias
  atual.ref = ref
  desenharCalendario()
  if (carregados[0] <= dias[0] && carregados.at(-1) >= dias.at(-1)) { Object.assign(atual, { ocupado: E.ocupado, eventos: E.google.eventos }); return desenharCalendario() }
  // As tarefas já estão na tela; horários ocupados e Google Agenda deste mês chegam em seguida.
  const chegou = campos => { if (escolha !== atual || atual.ref !== ref) return; Object.assign(atual, campos); if (janela.open && !$('[data-calendario]', janela)?.hidden) desenharCalendario() }
  api.ocupado(dias[0], dias.at(-1)).then(ocupado => chegou({ ocupado })).catch(console.warn)
  api.agenda({ acao: 'eventos', de: data(dias[0]).toISOString(), ate: data(somar(dias.at(-1), 1)).toISOString() }).then(g => chegou({ eventos: g.eventos })).catch(console.warn)
}
function formTarefa(t) {
  const metas = E.metas.filter(m => !m.done || m.id === t.goal_id)
  abrir(t.id ? 'Tarefa' : 'Nova tarefa', 'tarefa', `<input type="hidden" name="id" value="${esc(t.id)}"><input type="hidden" name="date" value="${t.date ?? ''}"><div data-calendario hidden></div><div data-resto>
    ${campo('O que é?', `<input name="title" maxlength="200" value="${esc(t.title)}" required>`)}
    <div class="duplo"><div class="campo">Dia<button type="button" class="dia-escolhido" data-a="trocar-dia">${t.date ? diaPorExtenso(t.date) : ''}</button></div>${t.series_id ? '' : campo('Repetir', `<select name="repetir">${op('', 'Não repetir')}${op('dia', 'Todo dia')}${op('semana', 'Toda semana')}${op('quinzena', 'Semana sim, semana não')}${op('mes', 'Todo mês')}</select>`)}</div>
    ${t.slot ? `<p class="nota">Dia fixo: ${esc(t.slot)}. O nome que você escrever vale só para este dia.</p>` : ''}
    ${t.series_id ? '' : `<div data-ate>${campo('Repetir até', '<input name="ate" type="date">')}<p class="nota" data-vezes></p>
      <label class="chave"><input type="checkbox" name="vaga"><span>A atividade muda a cada vez<small>Dê um nome geral, como “Faxina”, e escolha o que fazer ao planejar a semana</small></span></label></div>`}
    <div class="duplo">${campo('Começa', `<input name="start_time" type="time" value="${t.start_time?.slice(0, 5) ?? ''}">`)}${campo('Termina (opcional)', `<input name="end_time" type="time" value="${t.end_time?.slice(0, 5) ?? ''}">`)}</div>
    <p class="erro-form" data-fim-errado hidden>O término precisa ser depois do início. Corrija ou apague o horário.</p>
    ${campo('Tipo', `<select name="sphere">${op('pessoal', 'Pessoal', t.sphere)}${op('profissional', 'Profissional', t.sphere)}</select>`)}
    ${campo('Quem faz', `<select name="assignee_id">${op('', 'Os dois', t.assignee_id)}${E.pessoas.map(p => op(p.user_id, p.user_id === E.eu.id ? `${p.name} (eu)` : p.name, t.assignee_id)).join('')}</select>`)}
    ${campo('Avisar no celular', `<select name="remind_min">${[['', 'Não avisar'], [0, 'Na hora'], [10, '10 minutos antes'], [30, '30 minutos antes'], [60, '1 hora antes'], [1440, '1 dia antes']].map(([v, n]) => op(v, n, t.remind_min)).join('')}</select>`)}
    <p class="nota" data-semhora>Sem horário, o aviso chega às 20h do dia anterior.</p>
    ${campo('Meta', `<select name="goal_id">${op('', 'Nenhuma', t.goal_id)}${metas.map(m => op(m.id, nomeMeta(m), t.goal_id)).join('')}</select>`)}
    ${E.filhos.length ? campo('Filho', `<select name="child_id">${op('', 'Nenhum', t.child_id)}${E.filhos.map(f => op(f.id, f.name, t.child_id)).join('')}</select>`) : ''}
    ${campo('Anotações', `<textarea name="notes" rows="2" maxlength="2000">${esc(t.notes)}</textarea>`)}
    ${!t.id || t.owner_id === E.eu.id ? `<label class="chave"><input type="checkbox" name="private" ${t.private ? 'checked' : ''}><span>Privado<small>Só você vê</small></span></label>
    <label class="chave" data-ocupado><input type="checkbox" name="show_busy" ${t.show_busy ? 'checked' : ''}><span>Mostrar como "Ocupado"<small>A outra pessoa vê só o horário</small></span></label>` : ''}
    ${t.series_id ? `<label class="chave"><input type="checkbox" name="proximas"><span>Mudar também as próximas<small>${t.slot ? 'O dia e o nome de cada uma continuam os mesmos' : 'O dia de cada uma continua o mesmo'}</small></span></label>` : ''}`,
    { apagar: t.id && ['tasks', t.id, t.series_id && 'Apagar só esta'], travado: t.id && !podeTarefa(t),
      fim: `${t.series_id && podeTarefa(t) ? `<button type="button" class="perigo largo" data-a="apagar-serie" data-id="${t.id}">Apagar esta e as próximas</button>` : ''}</div>` })
  if (!t.date) abrirCalendario(E.aba === 'semana' ? E.dia : hoje())
}
function formMeta(m) {
  const meu = !m.id || m.owner_id === E.eu.id
  abrir(m.id ? 'Meta' : 'Nova meta', 'meta', `<input type="hidden" name="id" value="${esc(m.id)}">
    ${campo('Qual é a meta?', `<input name="title" maxlength="200" value="${esc(m.title)}" required>`)}
    <div class="duplo">${campo('De quem', `<select name="area">${Object.entries(AREAS).filter(([k]) => meu || k !== 'pessoal').map(([k, n]) => op(k, n, m.area)).join('')}</select>`)}${campo('Tipo', `<select name="sphere">${op('pessoal', 'Pessoal', m.sphere)}${op('profissional', 'Profissional', m.sphere)}</select>`)}</div>
    ${campo('Prazo', `<select name="horizon">${Object.entries({ semana: 'Da semana', casa: 'Da casa', mes: 'Do mês', ano: 'Do ano', longo: 'Longo prazo' }).map(([k, n]) => op(k, n, m.room || m.casa ? 'casa' : m.horizon)).join('')}</select>`)}
    <div class="duplo" data-casa>${campo('Cômodo', `<input name="room" maxlength="40" list="comodos" autocomplete="off" placeholder="Cozinha, Quarto 2…" value="${esc(m.room)}">${listaComodos()}`)}${campo('Trabalho', `<select name="kind">${Object.entries(TRABALHOS).slice(1).map(([k, n]) => op(k, n, m.kind)).join('')}</select>`)}</div>
    <p class="nota" data-compra hidden>Entra sozinha na lista de itens para casa e fecha quando a compra é finalizada com a nota.</p>
    <div data-limite>${campo('Fazer até', `<input name="due" type="date" value="${m.due ?? ''}">`)}</div><div data-ano>${campo('Ano', `<input name="year" type="number" min="2000" max="2200" value="${m.year}" required>`)}</div>
    <p class="nota" data-casa-nota>Para virar rotina com o botão +1, preencha “Quero chegar a”.</p>
    <div data-filho>${campo('Filho', `<select name="child_id">${op('', 'Todos', m.child_id)}${E.filhos.map(f => op(f.id, f.name, m.child_id)).join('')}</select>`)}</div>
    <div data-pai>${campo('Faz parte de uma meta maior?', `<select name="parent_id">${op('', 'Não', m.parent_id)}${E.metas.filter(x => x.horizon === 'longo' && x.id !== m.id).map(x => op(x.id, x.title, m.parent_id)).join('')}</select>`)}</div>
    <div class="triplo">${campo('Já tenho', `<input name="current_value" type="number" min="0" step="any" inputmode="decimal" value="${m.current_value ?? 0}">`)}${campo('Quero chegar a', `<input name="target_value" type="number" min="0" step="any" inputmode="decimal" value="${m.target_value ?? ''}">`)}${campo('Medida', `<input name="unit" maxlength="20" placeholder="R$, km…" value="${esc(m.unit)}">`)}</div>
    <p class="nota">Sem número, o progresso vem das tarefas ligadas à meta.</p>
    ${campo('Anotações', `<textarea name="notes" rows="2" maxlength="2000">${esc(m.notes)}</textarea>`)}
    ${m.id && itemDaMeta(m) ? '' : `<label class="chave"><input type="checkbox" name="done" ${m.done ? 'checked' : ''}><span>Conquistada</span></label>`}
    ${meu ? `<label class="chave" data-privado><input type="checkbox" name="private" ${m.private ? 'checked' : ''}><span>Privada<small>Só você vê</small></span></label>` : ''}
    ${m.id && m.room ? `<button type="button" class="passo largo" data-a="passo" data-id="${m.id}">+ Pôr na agenda</button>` : ''}`,
    { apagar: m.id && ['goals', m.id], travado: m.id && !podeMeta(m) })
}
function formPostergar(metas) {
  if (!metas.length) return
  const m = metas[0], anual = !m.room && (m.horizon === 'ano' || m.horizon === 'longo')
  abrir(metas.length > 1 ? `Postergar ${metas.length} metas` : 'Postergar', 'postergar', `<input type="hidden" name="ids" value="${metas.map(x => x.id).join()}"><p>${metas.length > 1 ? 'Só as que ainda não foram feitas mudam de data.' : esc(nomeMeta(m))}</p>
    ${anual ? campo('Novo ano', `<input name="year" type="number" min="${hoje().slice(0, 4)}" max="2200" value="${Math.max(m.year + 1, Number(hoje().slice(0, 4)))}" required>`)
      : `<div class="acoes"><button type="button" data-a="adiar-para" data-v="${adiar(m.due, 'semana')}">Mais 1 semana</button><button type="button" data-a="adiar-para" data-v="${adiar(m.due, 'mes')}">Mais 1 mês</button></div>
    ${campo('Novo prazo', `<input name="due" type="date" min="${hoje()}" value="${adiar(m.due, m.horizon === 'mes' ? 'mes' : 'semana')}" required>`)}`}`)
}
function formFilho(f) {
  abrir(f.id ? 'Editar' : 'Adicionar filho', 'filho', `<input type="hidden" name="id" value="${esc(f.id)}">
    ${campo('Nome', `<input name="name" maxlength="40" value="${esc(f.name)}" required>`)}${campo('Nascimento', `<input name="birth_date" type="date" max="${hoje()}" value="${f.birth_date ?? ''}">`)}
    ${campo('Anotações', `<textarea name="notes" rows="4" maxlength="2000" placeholder="Escola, alergias, tamanho de roupa…">${esc(f.notes)}</textarea>`)}`, { apagar: f.id && ['children', f.id] })
}
const maisUmaHora = h => h >= '23:00' ? '' : `${String(Number(h.slice(0, 2)) + 1).padStart(2, '0')}${h.slice(2, 5)}`
function ajustarForm() {
  const f = $('form', janela), e = f?.elements, mostrar = (s, v) => { const x = $(s, f); if (x) x.hidden = !v }
  if (!f) return
  if (f.dataset.f === 'tarefa') {
    if (e.private?.checked) e.assignee_id.value = E.eu.id
    e.assignee_id.disabled = !!e.private?.checked
    e.end_time.disabled = !e.start_time.value
    if (!e.start_time.value) e.end_time.value = ''
    mostrar('[data-fim-errado]', e.end_time.value && e.end_time.value <= e.start_time.value)
    mostrar('[data-ocupado]', e.private?.checked && e.start_time.value)
    mostrar('[data-semhora]', !e.start_time.value && e.remind_min.value !== '')
    if (e.repetir) {
      const cada = e.repetir.value, dia = e.date.value
      if (cada && dia && (f.dataset.cada !== cada || f.dataset.dia !== dia)) e.ate.value = ateSugerido(dia, cada)
      Object.assign(f.dataset, { cada, dia }); e.ate.min = dia; if (dia) e.ate.max = mover('mes', dia, 12)
      const vezes = cada && dia && e.ate.value && e.ate.value <= e.ate.max ? repeticoes(dia, cada, e.ate.value).length : 0
      mostrar('[data-ate]', cada); mostrar('[data-vezes]', vezes)
      $('[data-vezes]', f).textContent = `Já marca ${vezes} ${vezes === 1 ? 'dia' : 'dias'} na agenda.`
    }
  }
  if (f.dataset.f === 'meta') {
    mostrar('[data-privado]', e.area.value === 'pessoal'); mostrar('[data-filho]', e.area.value === 'filhos'); const h = e.horizon.value, casa = h === 'casa', curta = h === 'semana' || h === 'mes'
    if (curta && !e.due.value) e.due.value = periodo(h, hoje()).ate
    mostrar('[data-pai]', h !== 'longo' && !casa); mostrar('[data-casa]', casa); mostrar('[data-casa-nota]', casa); mostrar('[data-limite]', casa || curta); mostrar('[data-ano]', !casa && !curta)
    mostrar('[data-compra]', casa && e.kind.value === 'comprar' && !e.target_value.value)
  }
}
const novaTarefa = x => formTarefa({ title: '', sphere: 'pessoal', assignee_id: E.eu.id, notes: '', remind_min: 30, ...x })

// ---------- ações ----------
const acoes = {
  'ligar-tranca': async () => { await ligarTranca('Planner da família'); desenhar(); avisar('Face ID ligado neste app') },
  'desligar-tranca': () => { desligarTranca(); desenhar() },
  aba: b => {
    const antes = visaoAtual(); E.aba = b.dataset.v; E.comodo = null; desenhar(); scrollTo(0, 0)
    return Promise.all([visaoAtual() !== antes && carregarPeriodo(), E.aba === 'resumo' && carregarResumo()])
  },
  planejar: b => { if (janela.open) janela.close(); if (E.aba !== 'semana') E.dia = hoje(); Object.assign(E, { esfera: 'tudo', quem: 'todos' }); return acoes.aba({ dataset: { v: 'planejar' } }) },
  resumo: b => { E.resumo.visao = b.dataset.v; desenhar(); $(`.resumo [data-v="${b.dataset.v}"]`).focus({ preventScroll: true }) },
  filtro: b => { E[b.dataset.c] = b.dataset.v; desenhar() },
  mover: b => { E.dia = b.dataset.v === '0' ? hoje() : mover(visaoAtual(), E.dia, Number(b.dataset.v)); return carregarPeriodo() },
  visao: b => { E.visao = b.dataset.v; try { localStorage.setItem('agenda-visao', E.visao) } catch { /* só não lembra da escolha */ } return carregarPeriodo() },
  'escolher-dia': b => {
    const antes = periodo(E.visao, E.dia).de; E.dia = b.dataset.v
    if (periodo(E.visao, E.dia).de !== antes) return carregarPeriodo()
    desenhar(); $(`.grade [data-v="${E.dia}"]`)?.focus({ preventScroll: true })
  },
  filtros: () => { E.filtros = !E.filtros; desenhar() },
  tema: b => { tema.mudar(b.dataset.c, b.dataset.v); desenhar() },
  criar: () => {
    janela.innerHTML = `<form><h2>Adicionar<button type="button" data-a="fechar" aria-label="Fechar">×</button></h2><div class="criar"><button type="button" data-a="nova-tarefa">${icone('semana')}Tarefa ou compromisso</button>
      <button type="button" data-a="planejar">${icone('semana')}Planejar a semana</button>
      <button type="button" data-a="nova-meta">${icone('metas')}Meta</button><button type="button" data-a="ir-lista">${icone('listas')}Item de compra</button></div></form>`
    janela.showModal()
  },
  'ir-lista': () => { janela.close(); E.aba = 'listas'; desenhar(); scrollTo(0, 0); $('.rapido input')?.focus() },
  ano: b => { E.ano += Number(b.dataset.v); desenhar() },
  'nova-tarefa': b => novaTarefa({ date: b.dataset.v, child_id: b.dataset.filho, sphere: E.esfera === 'profissional' ? 'profissional' : 'pessoal', assignee_id: b.dataset.filho ? null : E.eu.id }),
  'trocar-dia': () => abrirCalendario($('[name=date]', janela).value),
  'mes-tarefa': b => { const v = b.dataset.v; irParaMes(v === '0' ? hoje() : mover('mes', escolha.ref, Number(v))); $(`[data-a="mes-tarefa"][data-v="${v}"]`, janela).focus({ preventScroll: true }) },
  'dia-tarefa': b => {
    const e = $('form', janela).elements, botao = $('[data-a="trocar-dia"]', janela)
    e.date.value = b.dataset.v; botao.textContent = diaPorExtenso(b.dataset.v)
    $('[data-calendario]', janela).hidden = true; $('[data-resto]', janela).hidden = false; ajustarForm()
    janela.scrollTop = 0; (e.title.value ? botao : e.title).focus()
  },
  tarefa: b => formTarefa(E.tarefas.find(t => t.id === b.dataset.id)),
  meta: b => formMeta(E.metas.find(m => m.id === b.dataset.id)),
  comodo: b => { E.comodo = b.dataset.v ?? null; desenhar(); scrollTo(0, 0) },
  'novo-comodo': () => abrir('Novo cômodo', 'comodo', `${campo('Nome', '<input name="name" maxlength="40" placeholder="Cozinha, Quarto 2…" autocomplete="off" required>')}<p class="nota">Depois de salvar, crie a primeira meta. O cômodo fica guardado junto com ela.</p>`),
  'ref-meta': b => { E.refMeta = b.dataset.v === '0' ? hoje() : mover(E.horizonte, E.refMeta, Number(b.dataset.v)); desenhar() },
  postergar: b => formPostergar([E.metas.find(m => m.id === b.dataset.id)]),
  'postergar-casa': () => {
    const falta = comodos(E.metas, Number(hoje().slice(0, 4))).flatMap(c => c.itens), limite = prazoGeral(falta)
    formPostergar(falta.filter(m => !concluida(m) && podeMeta(m) && m.due && m.due <= limite))
  },
  'adiar-para': b => { $('[name=due]', janela).value = b.dataset.v },
  'mais-um': async b => {
    const m = E.metas.find(x => x.id === b.dataset.id)
    Object.assign(m, await api.salvar('goals', { id: m.id, current_value: Number(m.current_value) + 1 }))
    desenhar(); $(`[data-a="mais-um"][data-id="${m.id}"]`)?.focus({ preventScroll: true })
  },
  'nova-meta': b => {
    const filho = b.dataset.filho, h = E.aba === 'metas' ? E.horizonte : 'ano', casa = h === 'casa', curta = h === 'semana' || h === 'mes', ano = Number(hoje().slice(0, 4))
    formMeta({ title: '', casa, room: casa ? E.comodo ?? '' : '', kind: b.dataset.v === 'comprar' ? 'comprar' : 'limpeza', due: casa ? prazoGeral(E.metas.filter(m => m.room && m.due >= hoje())) : curta ? periodo(h, E.refMeta).ate : null,
      area: filho ? 'filhos' : casa ? 'familia' : E.area === 'todas' ? 'pessoal' : E.area, child_id: filho, sphere: !casa && E.esfera === 'profissional' ? 'profissional' : 'pessoal',
      horizon: casa ? 'ano' : h, year: casa || curta ? ano : h === 'longo' ? E.ano + 5 : E.ano, notes: '', unit: '' })
  },
  passo: b => { const m = E.metas.find(x => x.id === b.dataset.id); novaTarefa({ goal_id: m.id, child_id: m.child_id, sphere: m.sphere, private: m.private, assignee_id: m.area === 'pessoal' ? E.eu.id : null }) },
  filho: b => formFilho(E.filhos.find(f => f.id === b.dataset.id) ?? { name: '', notes: '' }),
  lista: b => { E.lista = b.dataset.id; desenhar() },
  'nova-lista': () => formLista({ name: '' }), 'editar-lista': b => formLista(E.listas.find(l => l.id === b.dataset.id)),
  item: b => formItem(E.itens.find(i => i.id === b.dataset.id)), finalizar: () => formFinalizar(),
  compra: b => verCompra(E.compras.find(c => c.id === b.dataset.id)),
  'apagar-compra': async b => {
    if (!confirm('Apagar a compra e a nota fiscal? A nota não pode ser recuperada. Os itens voltam para a lista.')) return
    await api.apagarCompra(E.compras.find(c => c.id === b.dataset.id)); janela.close(); await recarregar()
  },
  fechar: () => janela.close(),
  apagar: async b => {
    if (!confirm({ tasks: 'Apagar esta tarefa? Não dá para desfazer.', lists: 'Apagar a lista e todos os itens dela? Não dá para desfazer.', list_items: 'Apagar este item?' }[b.dataset.t] ?? 'Apagar? As tarefas ligadas continuam no planner. Não dá para desfazer.')) return
    await api.apagar(b.dataset.t, b.dataset.id); janela.close(); await recarregar(); if (b.dataset.t === 'tasks') sincronizar()
  },
  'apagar-serie': async b => {
    const t = E.tarefas.find(x => x.id === b.dataset.id)
    if (!confirm('Apagar esta tarefa e todas as próximas da repetição? Não dá para desfazer.')) return
    await api.apagarSerie(t.series_id, t.date); janela.close(); await recarregar(); sincronizar()
  },
  avisos: async () => {
    // O iPhone só mostra o pedido se ele vier direto do toque.
    if (await Notification.requestPermission() !== 'granted') throw new Error('Os avisos estão bloqueados. Libere nos Ajustes do celular, em Notificações, Planner.')
    const { chave } = await api.lembretes({ acao: 'chave' }), reg = await navigator.serviceWorker.ready
    const bytes = Uint8Array.from(atob(chave.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
    const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
    const r = await api.lembretes({ acao: 'ligar', sub: sub.toJSON() })
    E.avisos = true; desenhar(); sincronizar(); avisar(r.avisos ? 'Lembretes ligados. Mandei um de teste.' : 'Lembretes ligados, mas o teste não chegou.', !r.avisos)
  },
  'parar-avisos': async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
    if (sub) await api.lembretes({ acao: 'desligar', endpoint: sub.endpoint })
    E.avisos = false; desenhar(); sincronizar(); avisar('Lembretes desligados neste aparelho')
  },
  nome: () => abrir('Meu nome', 'nome', campo('Nome', `<input name="name" maxlength="40" value="${esc(pessoa(E.eu.id))}" required>`)),
  conectar: async () => { location.href = (await api.agenda({ acao: 'conectar', fuso: Intl.DateTimeFormat().resolvedOptions().timeZone })).url },
  sincronizar: async () => { const r = await api.agenda({ acao: 'sincronizar' }); if (r.erro) throw new Error(r.erro); avisar('Agenda atualizada') },
  desconectar: async () => { if (!confirm('Desconectar? O que já está na sua agenda continua lá, mas não será mais atualizado.')) return; await api.agenda({ acao: 'desconectar' }); E.google = { conectado: false, eventos: [] }; desenhar() },
  sair: () => api.sair(), modo: b => telaEntrar(b.dataset.v),
  trocar: async () => { api.trocar(); E.eu = await api.sessao(); await recarregar() },
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]')
  if (!b || b.type === 'checkbox') return
  b.disabled = true
  try { await acoes[b.dataset.a](b) } catch (e) { erro(e) } finally { b.disabled = false }
})
document.addEventListener('change', async ev => {
  if (janela.contains(ev.target)) {
    // O iPhone preenche o término com a hora atual ao tocar no campo; ao mudar o início, acertamos para 1 hora depois.
    const e = ev.target.form?.elements
    if (ev.target.name === 'start_time' && e.end_time.value && e.end_time.value <= e.start_time.value) e.end_time.value = maisUmaHora(e.start_time.value)
    return ajustarForm()
  }
  if (ev.target.dataset.a === 'no-carrinho') {
    const i = E.itens.find(x => x.id === ev.target.dataset.id), in_cart = ev.target.checked
    try { await api.salvar('list_items', { id: i.id, in_cart }); i.in_cart = in_cart } catch (e) { erro(e) }
    return desenhar()
  }
  if (ev.target.dataset.a === 'meta-feita') {
    const m = E.metas.find(x => x.id === ev.target.dataset.id), done = ev.target.checked, item = itemDaMeta(m)
    // Compra só fecha com a nota: marcar abre o Finalizar, e desmarcar mostra a compra feita.
    if (item) {
      ev.target.checked = !done
      if (item.purchase_id) return verCompra(E.compras.find(c => c.id === item.purchase_id)).catch(erro)
      return formFinalizar(E.listas.find(l => l.id === item.list_id), [item])
    }
    try { await api.salvar('goals', { id: m.id, done }); m.done = done } catch (e) { erro(e) }
    return desenhar()
  }
  if (ev.target.dataset.a !== 'feita') return
  const t = E.tarefas.find(x => x.id === ev.target.dataset.id), done = ev.target.checked
  try { await api.salvar('tasks', { id: t.id, done }); t.done = done; sincronizar() } catch (e) { erro(e) }
  redesenhar()
})
const nulo = v => v === '' || v == null ? null : v
const envios = {
  entrar: d => api.entrar(d.email, d.senha),
  cadastrar: async d => { const r = await api.cadastrar(d.email, d.senha); if (!r.session) { telaEntrar(); avisar('Enviamos um link para o seu e-mail. Confirme e depois entre.') } },
  recuperar: async d => { await api.recuperar(d.email); telaEntrar(); avisar('Se o e-mail tiver conta, o link chega em instantes.') },
  nova: async d => { await api.novaSenha(d.senha); trocandoSenha = false; avisar('Senha alterada'); await recarregar() },
  familia: async d => { await api.criarFamilia(d.nome, d.eu); await recarregar() },
  convite: async d => { await api.entrarFamilia(d.codigo, d.eu); await recarregar() },
  tarefa: async (d, e) => {
    const privado = e.private ? e.private.checked : false
    const t = { title: d.title.trim(), date: d.date, sphere: d.sphere, start_time: nulo(d.start_time), end_time: nulo(d.end_time), remind_min: d.remind_min === '' ? null : Number(d.remind_min),
      assignee_id: privado ? E.eu.id : nulo(d.assignee_id), goal_id: nulo(d.goal_id), child_id: nulo(d.child_id), notes: d.notes, private: privado, show_busy: privado && !!d.start_time && !!e.show_busy?.checked }
    if (t.end_time && t.end_time <= t.start_time) throw new Error('O horário de término precisa ser depois do início')
    if (d.repetir && !(d.ate >= d.date && d.ate <= mover('mes', d.date, 12))) throw new Error('Escolha até quando repetir, no máximo 1 ano')
    const dias = repeticoes(t.date, d.repetir, d.ate)
    if (dias.length > 1) Object.assign(t, { series_id: crypto.randomUUID(), slot: d.vaga ? t.title : '' })
    if (d.id) {
      const antes = E.tarefas.find(x => x.id === d.id), { date, title, ...campos } = t
      await api.salvar('tasks', { id: d.id, ...t }); dias.shift()
      if (d.proximas) await api.salvarSerie(antes.series_id, antes.date, antes.slot ? campos : { title, ...campos })
    }
    if (dias.length) await api.inserirVarios('tasks', dias.map(date => ({ ...t, date })))
    janela.close(); await recarregar(); sincronizar()
  },
  rapida: async (d, e) => {
    const title = d.title.trim()
    if (!title) return
    const t = await api.salvar('tasks', { title, date: d.date, sphere: E.esfera === 'profissional' ? 'profissional' : 'pessoal', assignee_id: E.aba === 'planejar' && E.para === 'dois' ? null : E.eu.id, remind_min: 30 })
    E.tarefas.push(t); if (e.title.value === d.title) e.title.value = ''
    redesenhar(); sincronizar()
  },
  vaga: async (d, e) => {
    const title = d.title.trim(), t = E.tarefas.find(x => x.id === d.id)
    if (!title) return
    Object.assign(t, await api.salvar('tasks', { id: d.id, title }))
    e.title.value = ''; e.title.blur(); redesenhar(); sincronizar()
  },
  meta: async (d, e) => {
    const casa = d.horizon === 'casa', curta = d.horizon === 'semana' || d.horizon === 'mes', due = casa || curta ? nulo(d.due) : null
    if (casa && !d.room.trim()) throw new Error('Diga qual é o cômodo da casa')
    if (curta && !due) throw new Error('Escolha até que dia fazer')
    const m = { title: d.title.trim(), area: d.area, sphere: d.sphere, horizon: casa ? 'ano' : d.horizon, year: due ? Number(due.slice(0, 4)) : Number(d.year), due, room: casa ? d.room.trim() : '', kind: d.kind,
      child_id: d.area === 'filhos' ? nulo(d.child_id) : null, parent_id: d.horizon !== 'longo' && !casa ? nulo(d.parent_id) : null,
      current_value: Number(d.current_value || 0), target_value: Number(d.target_value) || null, unit: d.unit.trim(), notes: d.notes, private: d.area === 'pessoal' && !!e.private?.checked, ...(e.done && { done: e.done.checked }) }
    await api.salvar('goals', d.id ? { id: d.id, ...m } : m); janela.close(); await recarregar()
  },
  postergar: async d => {
    const ids = d.ids.split(','), campos = d.due ? { due: d.due, year: Number(d.due.slice(0, 4)) } : { year: Number(d.year) }
    if ((await api.salvarVarios('goals', ids, campos)).length < ids.length) throw new Error('Algumas metas não mudaram. Atualize e tente de novo.')
    janela.close(); avisar(`${ids.length > 1 ? `${ids.length} metas adiadas` : 'Meta adiada'} para ${d.due ? curto(d.due) : d.year}`); await recarregar()
  },
  filho: async d => { const f = { name: d.name.trim(), birth_date: nulo(d.birth_date), notes: d.notes }; await api.salvar('children', d.id ? { id: d.id, ...f } : f); janela.close(); await recarregar() },
  comodo: d => { E.comodo = d.name.trim(); if (!E.comodo) throw new Error('Dê um nome ao cômodo'); janela.close(); desenhar(); scrollTo(0, 0) },
  item: async d => {
    await api.salvar('list_items', { list_id: listaAtual().id, title: d.title.trim(), quantity: d.quantity.trim(), ...(d.room != null && { room: E.comodoItem = d.room.trim() }) })
    await recarregarListas(); $('.rapido input')?.focus()
  },
  'item-editar': async d => { await api.salvar('list_items', { id: d.id, title: d.title.trim(), quantity: d.quantity.trim(), ...(d.room != null && { room: d.room.trim() }) }); janela.close(); await recarregarListas() },
  lista: async (d, e) => {
    const l = { name: d.name.trim(), private: !!e.private?.checked }
    E.lista = (await api.salvar('lists', d.id ? { id: d.id, ...l } : l)).id; janela.close(); await recarregarListas()
  },
  finalizar: async d => {
    const nota = await prepararNota(d.nota)
    await api.finalizar({ lista: d.lista, itens: d.itens.split(','), loja: d.loja.trim(), data: d.data, total: Number(d.total), nota }, E.familia.id, E.eu.id)
    janela.close(); avisar('Compra finalizada e nota guardada'); await recarregar()
  },
  nome: async d => { await api.salvarNome(d.name.trim(), E.eu.id); janela.close(); await recarregar() },
}
document.addEventListener('submit', async ev => {
  ev.preventDefault()
  const f = ev.target, b = $('button.principal, button:not([type=button])', f), d = Object.fromEntries(new FormData(f))
  if (b.disabled) return
  const antigo = $('.erro-form[role]', f); if (antigo) antigo.hidden = true
  b.disabled = true
  try { await envios[f.dataset.f](d, f.elements) } catch (e) { erro(e) } finally { b.disabled = false }
})
janela.addEventListener('click', e => { if (e.target === janela) janela.close() })
document.addEventListener('visibilitychange', () => { if (!document.hidden && E.familia && !janela.open && !trocandoSenha && !$('.rapido input')?.value && !digitando()) recarregar().catch(erro) })

// ---------- início ----------
let trocandoSenha = false
async function entrou(u) {
  if (E.eu?.id === u.id) return // o Supabase repete o aviso de login ao voltar para o app
  await pedirTranca()
  if (E.eu?.id === u.id) return
  E.eu = u
  if (!api.demo) guardarLogin()
  const q = new URLSearchParams(location.search)
  if (q.has('state') && (q.has('code') || q.has('error'))) {
    history.replaceState(null, '', location.pathname)
    if (q.has('code')) try { await api.agenda({ acao: 'concluir', code: q.get('code'), state: q.get('state') }); E.aba = 'ajustes'; avisar('Google Agenda conectada'); sincronizar() } catch (e) { erro(e) }
    else avisar('A conexão com o Google foi cancelada', true)
  }
  try { await recarregar() } catch (e) { E.eu = null; throw e }
  verAvisos().catch(console.warn)
}
vigiarTranca(async () => api.sair?.())
api.aoMudar((ev, u) => {
  if (ev === 'PASSWORD_RECOVERY') { trocandoSenha = true; E.eu = u; return telaEntrar('nova') }
  if (ev === 'SIGNED_OUT') { aoSairDaConta(); return location.reload() }
  if ((ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') && u && !trocandoSenha) entrou(u).catch(erro)
})
if ('serviceWorker' in navigator && !api.demo) navigator.serviceWorker.register('sw.js').catch(console.warn)
api.sessao().then(u => trocandoSenha ? null : u ? (api.demo ? entrou(u) : null) : telaEntrar()).catch(e => { if (semRede(e)) return esperarRede(app); telaEntrar(); erro(e) })
