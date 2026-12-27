// Lê as compras de cada pessoa na Pluggy. Só leitura: aqui não existe pagamento nem Pix.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { traduzir, casar, conciliar } from './nucleo.js'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const API = 'https://api.pluggy.ai'
const cors = { 'Access-Control-Allow-Origin': new URL(env('APP_URL') || 'https://ivopires77.github.io/').origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Vary': 'Origin' }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const ok = ({ data, error }: any) => { if (error) throw error; return data }
class Aviso extends Error {}

async function ler(slot: number, desde: string) {
  const p = slot === 1 ? 'PLUGGY_' : 'PLUGGY2_'
  const a = await fetch(API + '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: env(p + 'CLIENT_ID'), clientSecret: env(p + 'CLIENT_SECRET') }) })
  if (!a.ok) throw new Aviso('A Pluggy não aceitou a chave. Confira as chaves no Supabase.')
  const { apiKey } = await a.json()
  const get = async (c: string) => {
    const r = await fetch(API + c, { headers: { 'X-API-KEY': apiKey } })
    if (!r.ok) { console.error('Pluggy respondeu', r.status, c.split('?')[0].split('/').slice(0, 3).join('/')); throw new Aviso('A Pluggy não respondeu agora. Tente mais tarde.') }
    return r.json()
  }
  // Compras no cartão podem ser de meses antes da fatura em que caem.
  const antes = (dias: number) => new Date(Date.parse(desde) - dias * 864e5).toISOString().slice(0, 10), linhas: any[] = []
  for (const item of env(p + 'ITEM_ID').split(/[\s,;]+/).filter(Boolean)) {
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
    const dono = ok(await db.from('fin_bank_owners').select('*').eq('user_id', user.id).maybeSingle())
    if (!dono) return json({ conectado: false })
    const recebidas = await ler(dono.slot, dono.since), guardadas: any[] = []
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
