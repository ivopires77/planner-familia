// Traduz o que a Pluggy manda para o nosso app. Sem dependências, para poder ser testado.
const CATEGORIAS = [[/groceries/i, 'Mercado'], [/education|school|university|kindergarten|courses|bookstore/i, 'Escola'], [/kids/i, 'Filhos'], [/clothing/i, 'Roupas'],
  [/health|dentist|pharmacy|optometry|hospital|wellness|gym|sports practice/i, 'Saúde'], [/transport|taxi|automotive|gas station|parking|toll|vehicle|bicycle|traffic|car rental/i, 'Transporte'],
  [/housing|rent|houseware|utilities|water|electricity|^gas$|telecom|internet|mobile|^tv$|building tax|home insurance/i, 'Casa'],
  [/food|eating|delivery|leisure|travel|airport|accommodation|mileage|bus tickets|streaming|gaming|tickets|cinema|stadium|museum/i, 'Lazer']]
export const categoria = (c, kind) => kind === 'entrada' ? (/salary|retirement/i.test(c) ? 'Salário' : 'Outros') : CATEGORIAS.find(([r]) => r.test(c ?? ''))?.[1] ?? 'Outros'

export const diaBR = s => /T00:00:00(\.0+)?Z$/.test(s) || s.length === 10 ? s.slice(0, 10) : new Date(s).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const somarMes = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 10) }
const distancia = (a, b) => (+a.slice(0, 4) - +b.slice(0, 4)) * 12 + +a.slice(5, 7) - +b.slice(5, 7)
const limpar = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const semParcela = s => limpar(s.replace(/\(?\b(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\)?\s*$/i, '')) || s

// Dinheiro que só troca de lugar: contar isso como gasto somaria tudo duas vezes.
const soMuda = (t, cartao) => /same person transfer|credit card payment|automatic investment/i.test(t.category ?? '') || t.operationType === 'PAGAMENTO_FATURA'
  || /pag(amento|to)?\.?\s*(de\s*|da\s*)?(fatura|cart[aã]o)|fatura.*cart[aã]o/i.test(t.description ?? '') || (cartao && t.type === 'CREDIT' && /pagamento|pagto/i.test(t.description ?? ''))

export function traduzir({ tipo, transacoes, faturas = [] }, desde) {
  const cartao = tipo === 'CREDIT', vence = new Map(faturas.map(f => [f.id, diaBR(f.dueDate).slice(0, 7) + '-01']))
  // Cada banco conta o "mês da fatura" de um jeito; as faturas já fechadas mostram a diferença até o vencimento.
  const votos = {}
  for (const t of transacoes) { const m = t.creditCardMetadata, v = vence.get(m?.billId); if (v && m.billForecastDate) { const d = distancia(v, m.billForecastDate); votos[d] = (votos[d] ?? 0) + 1 } }
  const ajuste = Number(Object.entries(votos).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0)
  return transacoes.flatMap(t => {
    if (!cartao && t.status !== 'POSTED') return [] // agendado ou bloqueado ainda não saiu da conta
    const m = t.creditCardMetadata ?? {}, valor = Math.round(Math.abs(t.amountInAccountCurrency ?? t.amount) * 100) / 100
    const date = diaBR(t.date), month = !cartao ? date.slice(0, 7) + '-01' : vence.get(m.billId) ?? (m.billForecastDate ? somarMes(m.billForecastDate, ajuste) : date.slice(0, 7) + '-01')
    if (!valor || (cartao ? month < desde.slice(0, 7) + '-01' : date < desde)) return []
    const parcelado = m.totalInstallments > 1 && m.totalInstallments <= 60 && m.installmentNumber >= 1 && m.installmentNumber <= m.totalInstallments
    const kind = t.type === 'CREDIT' ? 'entrada' : 'gasto', bruto = limpar(t.description) || 'Sem nome', title = (parcelado ? semParcela(bruto) : bruto).slice(0, 80)
    return [{ bank_id: t.id, account: cartao ? 'cartao' : 'conta', kind, title, category: categoria(t.category, kind), amount: valor, date, month, part: parcelado ? m.installmentNumber : 1, parts: parcelado ? m.totalInstallments : 1,
      purchase: parcelado ? [title.toLowerCase(), m.totalInstallments, m.purchaseDate ? diaBR(m.purchaseDate) : '', t.accountId].join('|') : null, ignored: soMuda(t, cartao) }]
  })
}

// Compara com o que já temos. A mesma compra pode voltar com outro código quando a fatura fecha.
export function conciliar(guardadas, recebidas) {
  const porId = new Map(guardadas.map(g => [g.bank_id, g])), vieram = new Set(recebidas.map(r => r.bank_id)), sumidas = guardadas.filter(g => !vieram.has(g.bank_id))
  const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5, novas = [], mudar = []
  for (const r of recebidas) {
    let g = porId.get(r.bank_id)
    if (!g) {
      const i = sumidas.findIndex(s => s.account === r.account && s.kind === r.kind && Number(s.amount) === r.amount && s.part === r.part && s.parts === r.parts
        && dias(s.date, r.date) <= (s.title.slice(0, 8).toLowerCase() === r.title.slice(0, 8).toLowerCase() ? 35 : 3))
      if (i < 0) { novas.push(r); continue }
      g = sumidas.splice(i, 1)[0]
    }
    const { ignored, ...campos } = r // a escolha da pessoa de ignorar ou não fica como está
    if (Object.keys(campos).some(k => k === 'amount' ? Number(g[k]) !== r[k] : g[k] !== r[k])) mudar.push({ id: g.id, ...campos })
  }
  return { novas, mudar, apagar: sumidas.filter(s => !s.entry_id).map(s => s.id) }
}
