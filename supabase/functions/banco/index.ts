// Lê as compras de cada pessoa na Pluggy. Só leitura: aqui não existe pagamento nem Pix.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { traduzir, casar, conciliar, mudarDeFatura, lerChaves, lerItens, textoAviso, letras, montarOrcamento } from './nucleo.js'
import { novaChave, publica, pedido } from './aviso.js'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const API = 'https://api.pluggy.ai'
const cors = { 'Access-Control-Allow-Origin': new URL(env('APP_URL') || 'https://ivopires77.github.io/').origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Vary': 'Origin' }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const ok = ({ data, error }: any) => { if (error) throw error; return data }
class Aviso extends Error {}

type Chaves = { client_id: string, client_secret: string, items: string[] }
async function chavesDe(dono: any): Promise<Chaves> {
  const juntar = (l: string[]) => [...new Set([...l, ...(dono.extra_items ?? [])])]
  if (!dono.slot) {
    const k = ok(await db.from('fin_bank_keys').select('client_id, client_secret, items').eq('user_id', dono.user_id).maybeSingle())
    if (!k) throw new Aviso('Não achei as chaves deste banco. Ligue de novo em Ajustes.')
    return { ...k, items: juntar(k.items) }
  }
  const p = dono.slot === 1 ? 'PLUGGY_' : 'PLUGGY2_'
  return { client_id: env(p + 'CLIENT_ID'), client_secret: env(p + 'CLIENT_SECRET'), items: juntar(lerItens(env(p + 'ITEM_ID'))) }
}
async function entrar(k: Chaves) {
  const a = await fetch(API + '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: k.client_id, clientSecret: k.client_secret }) })
  if (!a.ok) throw new Aviso(a.status >= 500 ? 'A Pluggy não respondeu agora. Tente mais tarde.' : 'A Pluggy não aceitou as chaves. Confira o Client ID e o Client Secret.')
  const { apiKey } = await a.json()
  return async (c: string) => {
    const r = await fetch(API + c, { headers: { 'X-API-KEY': apiKey } })
    if (!r.ok) { console.error('Pluggy respondeu', r.status, c.split('?')[0].split('/').slice(0, 3).join('/')); throw new Aviso('A Pluggy não respondeu agora. Tente mais tarde.') }
    return r.json()
  }
}
// Antes de guardar as chaves, confirma que cada Item ID abre pelo menos uma conta.
async function conferir(k: Chaves) {
  const get = await entrar(k)
  for (const item of k.items) if (!(await get('/accounts?itemId=' + encodeURIComponent(item)).catch(() => null))?.results?.length) throw new Aviso('As chaves funcionam, mas não consegui abrir este Item ID: ' + item)
}
async function ler(k: Chaves, desde: string) {
  const get = await entrar(k)
  // Compras no cartão podem ser de meses antes da fatura em que caem.
  const antes = (dias: number) => new Date(Date.parse(desde) - dias * 864e5).toISOString().slice(0, 10), linhas: any[] = []
  for (const item of k.items) {
    for (const c of (await get('/accounts?itemId=' + encodeURIComponent(item))).results) {
      if (c.type !== 'BANK' && c.type !== 'CREDIT') continue
      const base = `/v2/transactions?accountId=${c.id}&dateFrom=${antes(c.type === 'CREDIT' ? 75 : 5)}`, transacoes: any[] = []
      for (let apos: string | null = '', n = 0; apos !== null; n++) {
        if (n > 40) throw new Aviso('Vieram compras demais de uma vez. Tente de novo.')
        const r: any = await get(base + (apos ? '&after=' + encodeURIComponent(apos) : ''))
        transacoes.push(...r.results)
        apos = r.next ? new URLSearchParams(r.next.slice(r.next.indexOf('?'))).get('after') : null
      }
      linhas.push(...traduzir({ tipo: c.type, transacoes, faturas: c.type === 'CREDIT' ? (await get('/bills?accountId=' + c.id)).results : [], nome: c.marketingName || c.name || '' }, c.type === 'CREDIT' ? desde : antes(5)))
    }
  }
  // Os dias a mais da conta servem só para achar o par de um estorno.
  return casar(linhas).filter((x: any) => x.account === 'cartao' || x.date >= desde)
}

async function atualizar(dono: any) {
  const quem = dono.user_id, recebidas = await ler(await chavesDe(dono), dono.since), guardadas: any[] = []
  for (let i = 0; ; i += 1000) { const p = ok(await db.from('fin_bank').select('*').eq('owner_id', quem).order('id').range(i, i + 999)); guardadas.push(...p); if (p.length < 1000) break }
  const { novas, mudar, apagar } = conciliar(guardadas, recebidas)
  for (const { id, ...x } of mudar) ok(await db.from('fin_bank').update(x).eq('id', id).eq('owner_id', quem))
  for (const { id, de, month } of mudarDeFatura(guardadas, mudar)) ok(await db.from('fin_entries').update({ month }).eq('id', id).eq('owner_id', quem).eq('month', de))
  for (let i = 0; i < apagar.length; i += 100) ok(await db.from('fin_bank').delete().eq('owner_id', quem).is('entry_id', null).in('id', apagar.slice(i, i + 100)))
  if (novas.length) ok(await db.from('fin_bank').upsert(novas.map((n: any) => ({ ...n, owner_id: quem })), { onConflict: 'owner_id,bank_id', ignoreDuplicates: true }))
  ok(await db.from('fin_bank_owners').update({ synced_at: new Date().toISOString() }).eq('user_id', quem))
  return novas
}

// Lê um mês do banco e monta o orçamento a partir dele. Não lança nada nem mexe nas compras já guardadas.
async function orcar(dono: any, mes: string) {
  const user_id = dono.user_id, inicio = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7) + '-01'
  if (!/^20\d\d-(0[1-9]|1[0-2])-01$/.test(mes) || mes >= inicio) throw new Aviso('Escolha um mês que já terminou.')
  if (ok(await db.from('fin_budget').select('id').eq('owner_id', user_id).not('base_month', 'is', null).limit(1)).length) throw new Aviso('Seu orçamento já foi montado. Agora é só editar.')
  const { household_id } = ok(await db.from('profiles').select('household_id').eq('user_id', user_id).single()), aprendidas = new Map()
  for (const b of ok(await db.from('fin_bank').select('title, date, fin_entries!inner(title, category)').eq('owner_id', user_id).eq('kind', 'gasto').order('date').limit(1000))) aprendidas.set(letras(b.title), b.fin_entries)
  const itens = montarOrcamento(await ler(await chavesDe(dono), mes), { mes, inicio, fora: dono.hidden ?? [], aprendidas })
  if (itens.length) ok(await db.from('fin_budget').insert(itens.map((x: any) => ({ ...x, household_id, owner_id: user_id, shared: false }))))
  return itens.length
}

// ---------- avisos no celular ----------
const guardado = async (name: string) => ok(await db.from('server_keys').select('value').eq('name', name).maybeSingle())?.value as string | undefined
// A chave que assina os avisos nasce no servidor, na primeira vez, e nunca sai dele.
async function chaveDeAviso() {
  let v = await guardado('vapid')
  if (!v) {
    ok(await db.from('server_keys').upsert({ name: 'vapid', value: JSON.stringify(await novaChave()) }, { onConflict: 'name', ignoreDuplicates: true }))
    v = await guardado('vapid')
  }
  return JSON.parse(v!)
}
async function avisar(quem: string, payload: any) {
  const k = await chaveDeAviso()
  let foram = 0
  for (const s of ok(await db.from('push_subs').select('*').eq('user_id', quem))) {
    try {
      const r = await fetch(s.endpoint, await pedido(k, s, payload, 'https://ivopires77.github.io/planner-familia/') as RequestInit)
      if (r.ok) foram++
      else console.error('Aviso recusado', new URL(s.endpoint).hostname, r.status)
      if (r.status === 404 || r.status === 410) ok(await db.from('push_subs').delete().eq('endpoint', s.endpoint)) // a pessoa desligou no aparelho
    } catch (e) { console.error('aviso', (e as Error).message) }
  }
  return foram
}
// Chamado de hora em hora pelo relógio do banco, só para quem ligou os avisos.
async function rodada() {
  const quem = [...new Set(ok(await db.from('push_subs').select('user_id')).map((s: any) => s.user_id))]
  if (!quem.length) return 0
  let n = 0
  for (const dono of ok(await db.from('fin_bank_owners').select('*').in('user_id', quem))) {
    try {
      const texto = textoAviso(await atualizar(dono))
      if (texto) n += await avisar(dono.user_id, texto)
    } catch (e) { console.error('rodada', (e as Error).message) }
  }
  return n
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const senha = req.headers.get('x-cron')
    if (senha) {
      if (senha !== await guardado('cron')) return json({ erro: 'Não autorizado' }, 401)
      const p = await req.json().catch(() => ({}))
      return json(p.acao === 'orcamento' ? { itens: await orcar(ok(await db.from('fin_bank_owners').select('*').eq('user_id', p.user_id).single()), p.mes) } : { avisos: await rodada() })
    }
    const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace('Bearer ', ''))
    if (!user) return json({ erro: 'Entre na sua conta' }, 401)
    const { acao, ...b } = await req.json().catch(() => ({}))
    let dono = ok(await db.from('fin_bank_owners').select('*').eq('user_id', user.id).maybeSingle())
    if (acao === 'chave-aviso') return json({ chave: publica(await chaveDeAviso()) })
    if (acao === 'ligar-aviso') {
      const { endpoint, keys } = b.sub ?? {}
      if (!dono) throw new Aviso('Ligue o seu banco primeiro, em Ajustes.')
      if (typeof endpoint !== 'string' || !keys?.p256dh || !keys?.auth) throw new Aviso('O celular não liberou os avisos. Tente de novo.')
      ok(await db.from('push_subs').upsert({ endpoint, user_id: user.id, p256dh: String(keys.p256dh), auth: String(keys.auth) }))
      return json({ avisos: await avisar(user.id, { title: 'Avisos ligados', body: 'Você vai saber aqui quando o banco mostrar movimentação nova.' }) })
    }
    if (acao === 'desligar-aviso') {
      ok(await db.from('push_subs').delete().eq('user_id', user.id).eq('endpoint', String(b.endpoint ?? '')))
      return json({ avisos: 0 })
    }
    if (acao === 'ligar' || acao === 'desligar') {
      if (dono?.slot) throw new Aviso('As chaves deste banco ficam no Supabase. Mude por lá.')
      if (acao === 'desligar') {
        // O que já foi lançado continua em fin_entries; só sai a lista vinda do banco.
        for (const t of ['fin_bank_keys', 'fin_bank_owners']) ok(await db.from(t).delete().eq('user_id', user.id))
        ok(await db.from('fin_bank').delete().eq('owner_id', user.id))
        return json({ conectado: false })
      }
      if (!ok(await db.from('profiles').select('user_id').eq('user_id', user.id).maybeSingle())) return json({ erro: 'Entre em uma família primeiro' }, 403)
      const k = lerChaves(b)
      if ('erro' in k) throw new Aviso(k.erro as string)
      await conferir(k as Chaves)
      ok(await db.from('fin_bank_keys').upsert({ user_id: user.id, ...k }))
      dono = ok(await db.from('fin_bank_owners').upsert({ user_id: user.id, slot: null, extra_items: [] }).select().single())
    }
    if (acao === 'adicionar') {
      if (!dono) throw new Aviso('Ligue o seu banco primeiro, em Ajustes.')
      const atual = await chavesDe(dono), k = lerChaves({ ...atual, itens: b.itens })
      if ('erro' in k) throw new Aviso(k.erro as string)
      const novos = k.items!.filter(i => !atual.items.includes(i))
      if (!novos.length) throw new Aviso('Este Item ID já está ligado.')
      await conferir({ ...atual, items: novos })
      dono = ok(await db.from('fin_bank_owners').update({ extra_items: [...(dono.extra_items ?? []), ...novos] }).eq('user_id', user.id).select().single())
    }
    if (!dono) return json({ conectado: false })
    if (acao === 'orcamento') return json({ itens: await orcar(dono, String(b.mes)) })
    const novas = await atualizar(dono)
    return json({ conectado: true, novas: novas.filter((n: any) => !n.ignored).length })
  } catch (e) {
    if (e instanceof Aviso) return json({ erro: e.message }, 400)
    console.error('banco', (e as Error).message)
    return json({ erro: 'Não consegui ler o banco. Tente de novo.' }, 500)
  }
})
