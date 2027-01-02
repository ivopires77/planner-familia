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
// Mês em que a compra foi feita. No cartão, "month" guarda o vencimento da fatura; cada parcela recua a mesma distância.
export function mesDaCompra(d, x) {
  const c = x.card_id && d.cartoes.find(k => k.id === x.card_id)
  if (!c) return x.month
  const m = mesDe(x.date)
  if (x.parts === 1) return m
  const [v, a] = [data(faturaDe(x.date, c)), data(m)]
  return somarMes(x.month, a.getMonth() - v.getMonth() + (a.getFullYear() - v.getFullYear()) * 12)
}
// Os centavos que sobram vão nas primeiras parcelas, e a soma dá sempre o total.
export function parcelar(total, n, de = 1) {
  const base = Math.floor(total / n), resto = total - base * n
  if (base < 1) throw new Error('O valor é pequeno demais para tantas parcelas')
  return Array.from({ length: n - de + 1 }, (_, i) => ({ part: de + i, valor: base + (de + i <= resto ? 1 : 0) }))
}
export const soma = l => l.reduce((t, x) => t + cent(x.amount), 0)
export const visto = (quem, x) => quem === 'tudo' || (quem === 'casa') === x.shared

// Gastos de uma conta ou cartão que a pessoa tirou do Resumo. O que entra na conta continua contando; crédito no cartão não é renda.
function foraDoResumo(d) {
  const fontes = d.ligado?.hidden ?? []
  return new Set(fontes.length ? d.banco.filter(b => b.entry_id && (b.kind === 'gasto' || b.account === 'cartao') && fontes.includes(b.source)).map(b => b.entry_id) : [])
}
// Entradas que se repetem e ainda não chegaram neste mês. A que chega pelo banco com o mesmo nome toma o lugar da prevista.
export function previstas(d, m, quem, agora) {
  if (m < agora || !d.previsoes?.length) return []
  const nome = new Map(d.banco.filter(b => b.entry_id).map(b => [b.entry_id, b.title])), usados = new Set()
  const chegaram = d.lancamentos.filter(x => x.kind === 'entrada' && x.month === m && !x.extra)
  return [...d.previsoes].sort((a, b) => b.match.length - a.match.length).flatMap(p => {
    const l = chegaram.filter(x => !usados.has(x.id) && x.owner_id === p.owner_id && [nome.get(x.id), x.title].some(t => chave(t).includes(p.match)))
    for (const x of l) usados.add(x.id)
    // Salário varia alguns reais; perto do previsto, já chegou.
    const v = cent(p.amount), veio = soma(l), falta = veio >= v * .9 ? 0 : v - veio
    return falta && visto(quem, p) ? [{ id: p.id, title: p.title, category: p.category, shared: p.shared, valor: falta, dia: vencimento(m, p.due_day) }] : []
  }).sort((a, b) => a.dia.localeCompare(b.dia))
}
// Duas contas, para não somar a compra e a fatura: "gastou" vale pelo dia da compra; "saiu" é o que sai da conta, com a fatura que vence no mês.
export function resumo(d, m, quem, agora = m) {
  const fontes = foraDoResumo(d), vejo = d.lancamentos.filter(x => visto(quem, x)), fora = x => x.hidden || fontes.has(x.id), todos = vejo.filter(x => mesDaCompra(d, x) === m)
  const l = todos.filter(x => !fora(x)), caixa = vejo.filter(x => x.month === m && !fora(x)), de = (k, y = caixa) => soma(y.filter(x => x.kind === k))
  const entrou = de('entrada'), gastou = de('gasto', l), saiu = de('gasto'), naFatura = de('gasto', caixa.filter(x => x.card_id)), noCartao = de('gasto', l.filter(x => x.card_id)), guardou = de('guardar'), cat = {}, vindo = {}, espera = previstas(d, m, quem, agora), previsto = espera.reduce((t, p) => t + p.valor, 0)
  for (const x of l) if (x.kind !== 'guardar') { const c = x.kind === 'gasto' ? cat : vindo; c[x.category] = (c[x.category] ?? 0) + cent(x.amount) }
  const pagos = {}
  for (const x of caixa) if (x.kind === 'gasto') pagos[x.category] = (pagos[x.category] ?? 0) + cent(x.amount)
  const maiores = c => Object.entries(c).sort((a, b) => b[1] - a[1])
  const falta = contasDoMes(d, m, quem).filter(c => c.tipo === 'conta' && !c.pago).reduce((t, c) => t + c.valor, 0)
  return { lista: l, oculto: soma(todos.filter(x => x.kind === 'gasto' && fora(x))), escondidos: todos.filter(x => x.hidden), entrou, eventual: soma(l.filter(x => x.extra)), gastou, noCartao, saiu, naFatura, guardou, previstas: espera, previsto, sobrou: entrou + previsto - saiu - guardou, falta, categorias: maiores(cat), pagos: maiores(pagos), entradas: maiores(vindo) }
}
// A fatura que vence no mês e a seguinte, que recebe as compras dele. No mês atual, também a que já se forma depois do fechamento.
export function faturas(d, m, quem, dia) {
  const fontes = foraDoResumo(d), l = d.lancamentos.filter(x => x.card_id && x.kind === 'gasto' && visto(quem, x) && !x.hidden && !fontes.has(x.id))
  return d.cartoes.flatMap(c => {
    const aberta = faturaDe(dia, c), meses = [m, somarMes(m, 1)]
    if (m === mesDe(dia) && aberta > meses[1]) meses.push(aberta)
    return meses.map(x => ({ id: c.id, nome: c.name, mes: x, valor: soma(l.filter(e => e.card_id === c.id && e.month === x)), fecha: c.closing_day, vence: vencimento(x, c.due_day), aberta: x >= aberta, atual: x === aberta, pago: d.faturas.some(f => f.card_id === c.id && f.month === x) }))
      .filter((x, _, todas) => todas.some(y => y.valor) && (x.valor || x.atual))
  }).sort((a, b) => a.vence.localeCompare(b.vence) || a.nome.localeCompare(b.nome))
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
export const usoDoLimite = (d, l, m) => soma(d.lancamentos.filter(x => x.kind === 'gasto' && mesDaCompra(d, x) === m && x.category === l.category && x.shared === l.shared && (l.shared || x.owner_id === l.owner_id)))
export const guardado = (d, id) => soma(d.lancamentos.filter(x => x.saving_id === id))

// Plano de dívidas, na ordem de pagamento. Sem valor combinado, vale o valor cheio.
export function planoDeDividas(d, quem) {
  const lista = (d.dividas ?? []).filter(x => visto(quem, x)).sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at)).map(x => {
    const total = cent(x.settle_amount ?? x.full_amount), pago = Math.round(total * x.paid_parts / x.parts), quitada = x.paid_parts === x.parts
    return { ...x, total, pago, quitada, falta: total - pago, proxima: quitada ? 0 : Math.round(total * (x.paid_parts + 1) / x.parts) - pago }
  }), somar = k => lista.reduce((t, x) => t + x[k], 0)
  return { lista, total: somar('total'), pago: somar('pago'), falta: somar('falta'), cheio: lista.reduce((t, x) => t + (x.quitada ? 0 : cent(x.full_amount)), 0), proxima: lista.find(x => !x.quitada) }
}

// Contas fixas do orçamento que vêm no cartão e ainda vão cair na fatura de m, que ainda não fechou.
// A cobrança é reconhecida pelo nome que o banco deu na compra que serviu de base e por um valor parecido.
export function fixasNoCartao(d, m, quem, dia) {
  const fontes = foraDoResumo(d), abertos = new Set(d.cartoes.filter(c => faturaDe(dia, c) <= m).map(c => c.id)), inicio = s => letras(s).slice(0, 9)
  const l = d.lancamentos.filter(x => x.card_id && x.kind === 'gasto' && visto(quem, x) && !x.hidden && !fontes.has(x.id)).map(x => ({ x, nome: inicio(origem(d, x)?.title ?? x.title) })).sort((a, b) => b.x.date.localeCompare(a.x.date))
  const igual = (h, { x, nome }) => inicio(h.nome) === nome && Math.abs(x.amount - h.valor) <= h.valor * .15
  return (d.orcamentos ?? []).filter(x => visto(quem, x) && x.history?.length && x.first_month <= m && (!x.last_month || m <= x.last_month)).flatMap(x => {
    const dele = l.filter(y => x.history.some(h => igual(h, y))), card_id = dele[0]?.x.card_id, caiu = soma(dele.filter(y => y.x.month === m).map(y => y.x))
    // Perto do valor de costume, já caiu por inteiro.
    return abertos.has(card_id) && caiu < cent(x.amount) * .85 ? [{ id: x.id, title: x.title, category: x.category, card_id, valor: cent(x.amount) - caiu }] : []
  })
}

// Orçado e gasto lado a lado, por categoria. Vale o mês do pagamento: compra no cartão conta no mês em que a fatura vence.
export function orcamento(d, m, quem, agora = m, dia) {
  const itens = (d.orcamentos ?? []).filter(x => visto(quem, x) && x.first_month <= m && (!x.last_month || m <= x.last_month)).sort((a, b) => cent(b.amount) - cent(a.amount) || a.title.localeCompare(b.title))
  const r = resumo(d, m, quem, agora), gasto = new Map(r.pagos), fixas = dia ? fixasNoCartao(d, m, quem, dia) : [], previsto = fixas.reduce((t, x) => t + x.valor, 0), nomes = [...new Set(itens.map(x => x.category))]
  // O que ainda vai cair na fatura já ocupa o orçamento; quando a cobrança chega, ela toma o lugar.
  for (const x of fixas) gasto.set(x.category, (gasto.get(x.category) ?? 0) + x.valor)
  const categorias = nomes.map(c => { const l = itens.filter(x => x.category === c); return { nome: c, itens: l, orcado: soma(l), gasto: gasto.get(c) ?? 0 } }).sort((a, b) => b.orcado - a.orcado)
  const entradas = r.entrou + r.previsto, parte = m >= agora && quem !== 'casa' ? Number(d.parteDividas?.[0]?.percent ?? 0) : 0
  const dividas = { percentual: parte, valor: Math.round(entradas * parte / 100), destinos: [] }, orcado = soma(itens) + dividas.valor
  // O dinheiro segue a ordem do plano. Dívida sem valor combinado ainda não recebe nada.
  let resta = dividas.valor
  for (const x of planoDeDividas(d, quem).lista) if (resta > 0 && !x.quitada && x.settle_amount != null) {
    const valor = Math.min(resta, x.proxima)
    dividas.destinos.push({ ...x, valor }); resta -= valor
  }
  dividas.resto = resta
  return { itens, categorias, fora: r.pagos.filter(([c]) => !nomes.includes(c)), dividas, orcado, gastou: r.saiu + previsto, fixas, previsto, entradas, sobra: entradas - orcado }
}

export function noOrcamento(d, id) { const x = d.orcamentos.find(k => k.id === id); if (!x) throw new Error('Este item não existe mais. Atualize a tela.'); return x }
// Último mês de um item tirado a partir de m. Sem nenhum mês antes, não sobra nada para guardar.
export const tirarDe = (x, m) => x.first_month < m ? somarMes(m, -1) : null

// ---------- vindo do banco ----------
// Uma linha por compra: as parcelas da mesma compra andam juntas.
export function grupos(banco) {
  const g = new Map()
  for (const x of banco) if (!x.ignored && !x.entry_id) { const k = x.purchase ?? x.id; g.has(k) ? g.get(k).push(x) : g.set(k, [x]) }
  return [...g.values()].map(l => { l.sort((a, b) => a.part - b.part); return { ...l[0], ids: l.map(x => x.id), quantas: l.length } }).sort((a, b) => b.date.localeCompare(a.date))
}
export const parecido = (d, x, usados) => d.lancamentos.find(l => !usados?.has(l.id) && l.kind === x.kind && cent(l.amount) === cent(x.amount) && l.part === x.part && !d.banco.some(b => b.entry_id === l.id)
  && (l.bill_id ? l.month === x.month : Math.abs(data(l.date) - data(x.date)) <= 4 * 864e5 + 36e5))
// O mesmo lugar aparece como "UNIVER* VIDEO" e "UNIVERVIDEO": compara só letras e números.
export const chave = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const VAZIAS = /^(boleto|parcela|deb|cred|compra|compras|debito|credito|cartao|visa|master|mastercard|elo|pagamento|pagto|pago|pix|ted|doc|transferencia|transf|enviado|enviada|recebido|recebida|efetuado|efetuada|realizado|realizada|loja|lojas|de|do|da|no|na|em|com|para|sem|nome|\d+)$/
const palavras = s => String(s ?? '').split(/[^\p{L}\d]+/u).filter(p => p && !VAZIAS.test(chave(p)))
export const semLoja = x => !palavras(x.title).length // "Compra no débito" não diz onde foi
export const origem = (d, e) => d.banco.find(b => b.entry_id === e.id)
// Compra no débito que ainda está sem o nome do lugar.
export const semLugar = (d, e) => { const b = e.kind === 'gasto' && semLoja(e) && origem(d, e); return !!b && semLoja(b) }
export const lugares = d => [...new Set(d.lancamentos.filter(e => e.kind === 'gasto' && !semLoja(e)).map(e => e.title))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
// A categoria que a pessoa já usa para este lugar.
export const categoriaDoLugar = (d, lugar) => d.lancamentos.filter(e => e.kind === 'gasto' && e.category !== 'Outros' && chave(e.title) === chave(lugar)).sort((a, b) => b.date.localeCompare(a.date))[0]?.category
export const pedaco = x => { const p = palavras(x.title); return p.find(w => chave(w).length >= 4) ?? p.join(' ') }
export const eventual = x => x.kind === 'entrada' && /13|decimo|reembolso|cashback|estorno|devolucao|restituicao|bonus/.test(chave(x.title))
export const regraDe = (d, x) => (d.regras ?? []).filter(r => r.kind === x.kind && chave(x.title).includes(r.match)).sort((a, b) => b.match.length - a.match.length)[0]
export const jaLancados = (d, kind, trecho) => { const ids = new Set(d.banco.filter(b => b.entry_id && b.kind === kind && chave(b.title).includes(trecho)).map(b => b.entry_id)); return d.lancamentos.filter(l => ids.has(l.id)) }
const antes = (d, serve) => { const b = d.banco.filter(b => b.entry_id && serve(b)).sort((a, b) => b.date.localeCompare(a.date))[0]; return b && d.lancamentos.find(e => e.id === b.entry_id) }
const letras = s => chave(s).replace(/\d/g, '')
// A regra da pessoa vale mais; depois, a última vez que lançou o mesmo nome; por fim, o palpite do banco.
export function sugestao(d, x) {
  const l = semLoja(x) ? null : antes(d, b => b.kind === x.kind && letras(b.title) === letras(x.title)), r = regraDe(d, x)
  return { title: l?.title ?? x.title, category: r?.category ?? l?.category ?? x.category, shared: r?.shared ?? l?.shared ?? false, extra: l?.extra ?? eventual(x) }
}
// Cada cartão do banco fica ligado ao apelido usado na última vez.
export function cartaoDe(d, x) {
  const l = antes(d, b => b.source === x.source && b.account === 'cartao'), id = l && d.cartoes.find(c => c.id === l.card_id)?.id
  // Primeira compra: serve o cartão cujo apelido aparece no nome que o banco dá.
  const peloNome = d.cartoes.filter(c => chave(c.name).length >= 4 && chave(x.source_name).includes(chave(c.name)))
  return id ?? (peloNome.length === 1 ? peloNome[0].id : d.cartoes.length === 1 && new Set(d.banco.filter(b => b.account === 'cartao').map(b => b.source)).size === 1 ? d.cartoes[0].id : null)
}
// O que lançar sozinho agora. Só fica de fora a compra de um cartão que o app ainda não sabe qual é.
export function planejar(d) {
  const usados = new Set(), ligar = [], lancar = []
  for (const x of grupos(d.banco)) {
    // O que já foi lançado à mão é ligado, parcela por parcela, em vez de contar duas vezes.
    const igual = parecido(d, x, usados), par = k => k.id === x.id ? igual : igual.group_id && d.lancamentos.find(e => e.group_id === igual.group_id && e.part === k.part && !usados.has(e.id)), faltam = []
    for (const k of d.banco.filter(b => x.ids.includes(b.id)).sort((a, b) => a.part - b.part)) {
      const e = igual && par(k)
      if (e) { usados.add(e.id); ligar.push({ id: k.id, entry_id: e.id }) } else faltam.push(k.id)
    }
    const card_id = x.account === 'cartao' ? cartaoDe(d, x) : null
    if (faltam.length && (x.account !== 'cartao' || card_id)) lancar.push({ ids: faltam, ...sugestao(d, x), card_id })
  }
  return { ligar, lancar }
}
// Lançamentos vindos do banco com o mesmo nome e a mesma categoria deste, e as outras parcelas dele.
export function doMesmoNome(d, e) {
  const veio = origem(d, e), nome = veio && !semLoja(veio) && letras(veio.title)
  const ids = new Set(nome ? d.banco.filter(b => b.entry_id && b.kind === veio.kind && letras(b.title) === nome).map(b => b.entry_id) : [])
  return d.lancamentos.filter(l => l.id === e.id || (e.group_id && l.group_id === e.group_id) || (ids.has(l.id) && l.category === e.category))
}
// O banco não disse a categoria e a pessoa ainda não respondeu. Uma pergunta por nome, das maiores para as menores.
export function duvidas(d) {
  const nome = b => b.kind + letras(b.title), respondidos = new Set(d.banco.filter(b => b.answered && !semLoja(b)).map(nome)), g = new Map(), porId = new Map(d.lancamentos.map(l => [l.id, l]))
  for (const b of d.banco) {
    const e = b.entry_id && porId.get(b.entry_id)
    if (!e || e.category !== 'Outros' || e.hidden || e.bill_id || b.answered || d.ligado?.hidden?.includes(b.source)) continue
    const vago = semLoja(b), k = vago ? b.purchase ?? b.id : nome(b)
    if (!vago && (respondidos.has(k) || regraDe(d, b))) continue
    g.has(k) ? g.get(k).lista.push(e) : g.set(k, { chave: k, vago, banco: b, lista: [e] })
  }
  return [...g.values()].map(x => ({ ...x, total: soma(x.lista) })).sort((a, b) => a.vago - b.vago || b.total - a.total)
}
// Categorias em uso, para oferecer nas listas também as que a pessoa criou.
export function criadas(d, kind) {
  const l = kind === 'entrada' ? d.previsoes : [...d.contas, ...d.limites, ...(d.orcamentos ?? [])], usadas = [...d.lancamentos, ...d.regras].filter(x => x.kind === kind)
  return [...new Set([...l, ...usadas].map(x => x.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}
