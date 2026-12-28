// Lê as compras de cada pessoa na Pluggy. Só leitura: aqui não existe pagamento nem Pix.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { traduzir, casar, conciliar, lerChaves, lerItens } from './nucleo.js'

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

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace('Bearer ', ''))
    if (!user) return json({ erro: 'Entre na sua conta' }, 401)
    const { acao, ...b } = await req.json().catch(() => ({}))
    let dono = ok(await db.from('fin_bank_owners').select('*').eq('user_id', user.id).maybeSingle())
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
    const recebidas = await ler(await chavesDe(dono), dono.since), guardadas: any[] = []
    for (let i = 0; ; i += 1000) { const p = ok(await db.from('fin_bank').select('*').eq('owner_id', user.id).order('id').range(i, i + 999)); guardadas.push(...p); if (p.length < 1000) break }
    const { novas, mudar, apagar } = conciliar(guardadas, recebidas)
    for (const { id, ...x } of mudar) ok(await db.from('fin_bank').update(x).eq('id', id).eq('owner_id', user.id))
    for (let i = 0; i < apagar.length; i += 100) ok(await db.from('fin_bank').delete().eq('owner_id', user.id).is('entry_id', null).in('id', apagar.slice(i, i + 100)))
    if (novas.length) ok(await db.from('fin_bank').upsert(novas.map((n: any) => ({ ...n, owner_id: user.id })), { onConflict: 'owner_id,bank_id', ignoreDuplicates: true }))
    ok(await db.from('fin_bank_owners').update({ synced_at: new Date().toISOString() }).eq('user_id', user.id))
    return json({ conectado: true, novas: novas.filter((n: any) => !n.ignored).length })
  } catch (e) {
    if (e instanceof Aviso) return json({ erro: e.message }, 400)
    console.error('banco', (e as Error).message)
    return json({ erro: 'Não consegui ler o banco. Tente de novo.' }, 500)
  }
})
