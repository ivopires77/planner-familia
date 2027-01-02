// Traduz o que a Pluggy manda para o nosso app. Sem dependências, para poder ser testado.
export const lerItens = s => [...new Set(String(s ?? '').split(/[\s,;]+/).filter(Boolean))]
// Confere o que a pessoa colou na tela de ligar o banco.
export function lerChaves(b) {
  const client_id = String(b?.client_id ?? '').trim(), client_secret = String(b?.client_secret ?? '').trim(), items = lerItens(b?.itens)
  const inteiro = s => s && s.length <= 200 && !/\s/.test(s)
  if (!inteiro(client_id) || !inteiro(client_secret)) return { erro: 'Confira o Client ID e o Client Secret. Copie e cole sem espaços.' }
  if (!items.length || items.length > 20 || !items.every(i => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(i))) return { erro: 'Confira o Item ID. Ele é um código comprido, com letras, números e traços.' }
  return { client_id, client_secret, items }
}

const CATEGORIAS = [[/groceries/i, 'Mercado'], [/education|school|university|kindergarten|courses|bookstore/i, 'Escola'], [/kids/i, 'Filhos'], [/clothing/i, 'Roupas'],
  [/health|dentist|pharmacy|optometry|hospital|wellness|gym|sports practice/i, 'Saúde'], [/transport|taxi|automotive|gas station|parking|toll|vehicle|bicycle|traffic|car rental/i, 'Transporte'],
  [/housing|rent|houseware|utilities|water|electricity|^gas$|telecom|internet|mobile|^tv$|building tax|home insurance/i, 'Casa'],
  [/food|eating|delivery|leisure|travel|airport|accommodation|mileage|bus tickets|streaming|gaming|tickets|cinema|stadium|museum/i, 'Lazer']]
export const categoria = (c, kind) => kind === 'entrada' ? (/salary|retirement/i.test(c) ? 'Salário' : 'Outros') : CATEGORIAS.find(([r]) => r.test(c ?? ''))?.[1] ?? 'Outros'

export const diaBR = s => /T00:00:00(\.0+)?Z$/.test(s) || s.length === 10 ? s.slice(0, 10) : new Date(s).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const horaBR = s => s.length === 10 || /T00:00:00(\.0+)?Z$/.test(s) ? null : new Date(s).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
const somarMes = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 10) }
const distancia = (a, b) => (+a.slice(0, 4) - +b.slice(0, 4)) * 12 + +a.slice(5, 7) - +b.slice(5, 7)
const limpar = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const semParcela = s => limpar(s.replace(/\(?\b(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\)?\s*$/i, '')) || s

const SALARIO = /\bsal[aá]rio\b/i
// Dinheiro que só troca de lugar: contar isso como gasto somaria tudo duas vezes.
function motivo(t, cartao) {
  const nome = t.description ?? '', cat = t.category ?? ''
  if (/credit card payment/i.test(cat) || t.operationType === 'PAGAMENTO_FATURA' || /pag(amento|to)?\.?\s*(de\s*|da\s*|do\s*)?(fatura|cart[aã]o)|fatura.*cart[aã]o/i.test(nome) || (cartao && t.type === 'CREDIT' && /pagamento|pagto/i.test(nome))) return 'fatura'
  if (t.type === 'CREDIT' && SALARIO.test(nome)) return null // salário que chega de uma conta no nome da própria pessoa é renda
  // A Pluggy às vezes chama parcela de empréstimo de transferência própria; essa conta como gasto.
  return /same person transfer|automatic investment/i.test(cat) && !/empr[eé]st|financiam|cons[oó]rcio/i.test(nome) ? 'propria' : null
}

// Número da parcela: o que o banco informa; senão, o que dá para concluir com segurança pelo nome e pelas compras irmãs.
function acharParcelas(transacoes) {
  const r = new Map(), irmas = new Map(), iguais = new Map(), junta = (m, k, x) => m.has(k) ? m.get(k).push(x) : m.set(k, [x])
  const vale = (n, de) => de > 1 && de <= 60 && n >= 1 && n <= de
  for (const t of transacoes) {
    const m = t.creditCardMetadata ?? {}, nome = limpar(t.description), escrito = nome.match(/(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\)?$/i)
    if (vale(m.installmentNumber, m.totalInstallments)) { r.set(t.id, [m.installmentNumber, m.totalInstallments]); continue }
    const n = escrito && [Number(escrito[1]), Number(escrito[2])]
    if (n && vale(...n)) {
      if (/parc(ela)?\.?\s*\d{1,2}\s*(\/|de)\s*\d{1,2}\)?$/i.test(nome)) r.set(t.id, n)
      else junta(irmas, [semParcela(nome), t.amount, n[1], t.date].join('|'), [t, n]) // "05/12" sozinho pode ser só uma data
    } else if (!m.billId && !m.billForecastDate && t.status === 'PENDING') junta(iguais, [nome, t.amount, t.date].join('|'), t)
  }
  for (const l of irmas.values()) if (new Set(l.map(([, n]) => n[0])).size > 1) for (const [t, n] of l) r.set(t.id, n)
  // Muitas linhas idênticas no mesmo dia, ainda por vencer: é uma compra parcelada sem número.
  for (const l of iguais.values()) if (l.length >= 6 && l.length <= 60) l.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1)).forEach((t, i) => r.set(t.id, [i + 1, l.length]))
  return r
}

export function traduzir({ tipo, transacoes, faturas = [], nome = '' }, desde, hoje = new Date().toISOString().slice(0, 10)) {
  const cartao = tipo === 'CREDIT', vence = new Map(faturas.map(f => [f.id, diaBR(f.dueDate).slice(0, 7) + '-01'])), parcelas = cartao ? acharParcelas(transacoes) : new Map()
  // Cada banco conta o "mês da fatura" de um jeito; as faturas já fechadas mostram a diferença até o vencimento.
  const votos = {}
  for (const t of transacoes) { const m = t.creditCardMetadata, v = vence.get(m?.billId); if (v && m.billForecastDate) { const d = distancia(v, m.billForecastDate); votos[d] = (votos[d] ?? 0) + 1 } }
  const ajuste = Number(Object.entries(votos).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0)
  // Sem o mês informado, usa o fechamento da última fatura (ou uma semana antes do vencimento).
  const ultima = [...faturas].sort((a, b) => b.dueDate.localeCompare(a.dueDate))[0], paga = ultima && diaBR(ultima.dueDate)
  const fecha = ultima && (ultima.billClosingDate ? diaBR(ultima.billClosingDate) : new Date(Date.parse(paga) - 7 * 864e5).toISOString().slice(0, 10))
  const peloDia = d => somarMes(d, ultima ? (d.slice(8) >= fecha.slice(8) ? 1 : 0) + distancia(paga, fecha) : 0)
  const base = t => semParcela(limpar(t.description)) + '|' + parcelas.get(t.id)?.[1], datas = new Map()
  for (const t of transacoes) if (parcelas.has(t.id)) datas.set(base(t), (datas.get(base(t)) ?? new Set()).add(diaBR(t.date)))
  const compraDe = t => { const c = t.creditCardMetadata?.purchaseDate; return c && diaBR(c) }, irmas = new Map(), meses = new Map()
  for (const t of transacoes) if (parcelas.has(t.id)) { const k = base(t) + '|' + (compraDe(t) ?? diaBR(t.date)); irmas.has(k) ? irmas.get(k).push(t) : irmas.set(k, [t]) }
  const variasNoDia = new Set([...irmas.values()].filter(l => new Set(l.map(t => parcelas.get(t.id)[0])).size > 1).flat())
  // Parcelas que vêm todas com o dia da compra são espalhadas, uma por mês.
  const vemJuntas = t => parcelas.has(t.id) && (compraDe(t) ? compraDe(t) === diaBR(t.date) : datas.get(base(t)).size === 1 || variasNoDia.has(t))
  // Última fatura fechada que já tem compras. O que ainda está pendente e fora dela só pode ser da seguinte, mesmo que o banco preveja outro mês.
  const fechada = [...vence].filter(([id]) => transacoes.some(t => t.creditCardMetadata?.billId === id)).map(([, m]) => m).sort().at(-1)
  const aberta = (t, mes) => fechada && t.status === 'PENDING' && !vence.has(t.creditCardMetadata?.billId) && mes <= fechada ? somarMes(fechada, 1) : mes
  const mesDe = t => { const m = t.creditCardMetadata ?? {}, d = diaBR(t.date); return vence.get(m.billId) ?? aberta(t, m.billForecastDate ? somarMes(m.billForecastDate, ajuste) : somarMes(peloDia(d), vemJuntas(t) ? parcelas.get(t.id)[0] - 1 : 0)) }
  // Alguns bancos põem todas as parcelas futuras na próxima fatura. Fatura que já venceu fica como está.
  const vencidas = new Set(faturas.filter(f => diaBR(f.dueDate) < hoje).map(f => f.id))
  for (const l of irmas.values()) {
    let antes = null
    for (const t of l.sort((a, b) => parcelas.get(a.id)[0] - parcelas.get(b.id)[0])) {
      const n = parcelas.get(t.id)[0], minimo = antes && somarMes(antes.mes, n - antes.n)
      let mes = mesDe(t)
      if (minimo && mes < minimo && !vencidas.has(t.creditCardMetadata?.billId)) mes = minimo
      meses.set(t.id, mes); antes = { n, mes }
    }
  }
  return transacoes.flatMap(t => {
    if (!cartao && t.status !== 'POSTED') return [] // agendado ou bloqueado ainda não saiu da conta
    const valor = Math.round(Math.abs(t.amountInAccountCurrency ?? t.amount) * 100) / 100, date = diaBR(t.date)
    const p = parcelas.get(t.id), compra = compraDe(t), juntas = vemJuntas(t)
    const month = !cartao ? date.slice(0, 7) + '-01' : meses.get(t.id) ?? mesDe(t)
    if (!valor || (cartao ? month < desde.slice(0, 7) + '-01' : date < desde)) return []
    const kind = t.type === 'CREDIT' ? 'entrada' : 'gasto', bruto = limpar(t.description) || 'Sem nome', title = (p ? semParcela(bruto) : bruto).slice(0, 80), reason = motivo(t, cartao)
    return [{ bank_id: t.id, account: cartao ? 'cartao' : 'conta', kind, title, category: kind === 'entrada' && SALARIO.test(bruto) ? 'Salário' : categoria(t.category, kind), amount: valor, date, hour: cartao ? null : horaBR(t.date), month, part: p?.[0] ?? 1, parts: p?.[1] ?? 1,
      purchase: p ? [title.toLowerCase(), p[1], compra ?? (juntas ? date : ''), t.accountId].join('|') : null, ignored: !!reason, reason,
      source: t.accountId, source_name: limpar(String(nome).replace(/[\d*.-]{4,}/g, '')).slice(0, 40) || null }] // sem número de conta ou cartão
  })
}

// Olha todas as contas juntas e acha pares que se anulam.
export function casar(linhas) {
  const dias = (a, b) => (Date.parse(a.date) - Date.parse(b.date)) / 864e5, conta = linhas.filter(x => x.account === 'conta')
  const livre = x => !x.reason && !x.velha, saidas = conta.filter(x => x.kind === 'gasto'), entradas = conta.filter(x => x.kind === 'entrada')
  const par = (e, serve) => saidas.filter(s => livre(s) && s.amount === e.amount && serve(s)).sort((a, b) => Math.abs(dias(e, a)) - Math.abs(dias(e, b)))[0]
  // Débito que o banco tentou e devolveu: não saiu dinheiro.
  for (const e of entradas) if (livre(e) && /estorn|devol|revers/i.test(e.title)) {
    const s = par(e, s => s.source === e.source && dias(e, s) >= 0 && dias(e, s) <= 3)
    if (s) for (const x of [e, s]) Object.assign(x, { reason: 'estorno', ignored: true, velha: x === e })
  }
  // O banco repete a tentativa todo dia útil; basta guardar as do último dia.
  const ultimo = {}
  for (const x of saidas) if (x.reason === 'estorno' && x.date > (ultimo[x.source] ?? '')) ultimo[x.source] = x.date
  for (const x of saidas) if (x.reason === 'estorno') x.velha = x.date !== ultimo[x.source]
  // Saiu de uma conta sua e entrou em outra.
  const mudou = x => /pix|ted|doc|transf/i.test(x.title)
  for (const e of entradas) if (livre(e)) {
    const s = par(e, s => s.source !== e.source && Math.abs(dias(e, s)) <= 1 && (mudou(s) || mudou(e)))
    if (s) for (const x of [e, s]) Object.assign(x, { reason: 'propria', ignored: true })
  }
  // Entrou e saiu o mesmo valor no mesmo dia: só avisa, quem decide é a pessoa.
  for (const e of entradas) if (livre(e)) { const s = par(e, s => s.date === e.date); if (s) for (const x of [e, s]) x.reason = 'passagem' }
  return linhas
}

// Compara com o que já temos. A mesma compra pode voltar com outro código quando a fatura fecha.
export function conciliar(guardadas, recebidas) {
  const porId = new Map(guardadas.map(g => [g.bank_id, g])), vieram = new Set(recebidas.map(r => r.bank_id)), sumidas = guardadas.filter(g => !vieram.has(g.bank_id))
  const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5, novas = [], mudar = [], apagar = []
  for (const r of recebidas) {
    const { ignored, velha, ...campos } = r
    let g = porId.get(r.bank_id)
    if (velha && !g?.entry_id) { if (g) apagar.push(g.id); continue }
    if (!g) {
      const i = sumidas.findIndex(s => s.account === r.account && s.source === r.source && s.kind === r.kind && Number(s.amount) === r.amount && s.part === r.part && s.parts === r.parts
        && dias(s.date, r.date) <= (s.title.slice(0, 8).toLowerCase() === r.title.slice(0, 8).toLowerCase() ? 35 : 3))
      if (i < 0) { novas.push({ ...campos, ignored }); continue }
      g = sumidas.splice(i, 1)[0]
    }
    // O motivo para deixar fora sumiu: a compra volta a contar.
    const voltou = g.ignored && !g.entry_id && !ignored && ['fatura', 'propria', 'estorno'].includes(g.reason) && r.reason !== g.reason
    // A escolha da pessoa de ignorar ou não fica como está, a menos que surja um motivo novo.
    if (Object.keys(campos).some(k => k === 'amount' ? Number(g[k]) !== r[k] : (g[k] ?? null) !== (r[k] ?? null))) mudar.push({ id: g.id, ...campos, ...ignored && r.reason !== g.reason && !g.entry_id && { ignored }, ...voltou && { ignored: false } })
  }
  return { novas, mudar, apagar: [...apagar, ...sumidas.filter(s => !s.entry_id).map(s => s.id)] }
}

// Quando o banco muda a compra de fatura, o lançamento vai junto, menos se a pessoa já tinha escolhido outro mês.
export function mudarDeFatura(guardadas, mudar) {
  const porId = new Map(guardadas.map(g => [g.id, g]))
  return mudar.flatMap(({ id, month }) => { const g = porId.get(id); return g?.entry_id && g.account === 'cartao' && month && month !== g.month ? [{ id: g.entry_id, de: g.month, month }] : [] })
}

// Texto do aviso no celular. Uma compra parcelada conta uma vez, e o que é antigo não vira novidade.
export function textoAviso(novas, hoje = new Date().toISOString().slice(0, 10)) {
  const vistas = new Set(), rs = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const l = [...novas].sort((a, b) => b.date.localeCompare(a.date) || a.part - b.part).filter(x => {
    if (x.ignored || (Date.parse(hoje) - Date.parse(x.date)) / 864e5 > 10 || vistas.has(x.purchase)) return false
    if (x.purchase) vistas.add(x.purchase)
    return true
  })
  if (!l.length) return null
  const linha = x => `${x.title}: ${x.kind === 'entrada' ? '+' : '−'} ${rs(x.amount)}${x.parts > 1 ? `, parcela ${x.part} de ${x.parts}` : ''}`
  return { title: l.length > 1 ? `${l.length} movimentações novas` : l[0].kind === 'entrada' ? 'Dinheiro entrou' : 'Gasto novo', body: [...l.slice(0, 3).map(linha), ...l.length > 3 ? [`e mais ${l.length - 3}`] : []].join('\n') }
}

// Mesmo nome com outro número ou acento é o mesmo lugar.
export const letras = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')
// Um item de orçamento por lugar, com a soma do mês. "aprendidas" traz o nome e a categoria que a pessoa já usa.
export function montarOrcamento(linhas, { mes, inicio, fora = [], aprendidas = new Map() }) {
  const g = new Map(), devolvidas = linhas.filter(x => x.kind === 'entrada' && x.account === 'cartao' && x.month === mes)
  for (const x of linhas) {
    // Fica de fora o que não é gasto de verdade e o que a pessoa tirou do Resumo.
    if (x.kind !== 'gasto' || x.month !== mes || x.ignored || fora.includes(x.source)) continue
    const volta = devolvidas.findIndex(e => e.source === x.source && e.title === x.title && e.amount === x.amount)
    if (volta >= 0) { devolvidas.splice(volta, 1); continue } // compra devolvida na mesma fatura
    const fim = x.parts > 1 ? somarMes(mes, x.parts - x.part) : null
    if (fim && fim < inicio) continue // a última parcela já passou
    const k = letras(x.title) + (fim ? '|' + x.purchase + fim : '')
    g.has(k) ? g.get(k).l.push(x) : g.set(k, { fim, l: [x] })
  }
  return [...g.values()].map(({ fim, l }) => {
    const a = aprendidas.get(letras(l[0].title)), cent = l.reduce((t, x) => t + Math.round(x.amount * 100), 0)
    return { title: a?.title ?? l[0].title, category: a?.category ?? l[0].category, amount: cent / 100, first_month: inicio, last_month: fim, base_month: mes,
      history: l.sort((a, b) => a.date.localeCompare(b.date)).map(x => ({ dia: x.date, nome: x.title, valor: x.amount })) }
  }).sort((a, b) => b.amount - a.amount)
}
