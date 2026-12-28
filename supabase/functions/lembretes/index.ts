// Lembretes do Planner no celular: antes de cada atividade e, às 21h, o que ficou sem fazer.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { novaChave, publica, pedido } from '../banco/aviso.js'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const APP = 'https://ivopires77.github.io/planner-familia/'
const cors = { 'Access-Control-Allow-Origin': new URL(env('APP_URL') || APP).origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Vary': 'Origin' }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const ok = ({ data, error }: any) => { if (error) throw error; return data }

const guardado = async (name: string) => ok(await db.from('server_keys').select('value').eq('name', name).maybeSingle())?.value as string | undefined
// A mesma chave que assina os avisos do Finanças.
async function chaveDeAviso() {
  let v = await guardado('vapid')
  if (!v) {
    ok(await db.from('server_keys').upsert({ name: 'vapid', value: JSON.stringify(await novaChave()) }, { onConflict: 'name', ignoreDuplicates: true }))
    v = await guardado('vapid')
  }
  return JSON.parse(v!)
}
async function avisar(quem: string, title: string, body: string) {
  const k = await chaveDeAviso()
  let foram = 0
  for (const s of ok(await db.from('planner_subs').select('*').eq('user_id', quem))) {
    try {
      const r = await fetch(s.endpoint, await pedido(k, s, { title, body, url: './', icon: 'icone-192.png' }, APP) as RequestInit)
      if (r.ok) foram++
      else console.error('Lembrete recusado', new URL(s.endpoint).hostname, r.status)
      if (r.status === 404 || r.status === 410) ok(await db.from('planner_subs').delete().eq('endpoint', s.endpoint)) // a pessoa desligou no aparelho
    } catch (e) { console.error('lembrete', (e as Error).message) }
  }
  return foram
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const senha = req.headers.get('x-cron')
    if (senha) {
      if (senha !== await guardado('cron')) return json({ erro: 'Não autorizado' }, 401)
      let n = 0
      for (const r of ok(await db.rpc('claim_reminders'))) n += await avisar(r.user_id, r.title, r.body)
      return json({ avisos: n })
    }
    const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace('Bearer ', ''))
    if (!user) return json({ erro: 'Entre na sua conta' }, 401)
    if (!ok(await db.from('profiles').select('user_id').eq('user_id', user.id).maybeSingle())) return json({ erro: 'Entre em uma família primeiro' }, 403)
    const { acao, sub, endpoint } = await req.json().catch(() => ({}))
    if (acao === 'chave') return json({ chave: publica(await chaveDeAviso()) })
    if (acao === 'estado') return json({ ligado: !!ok(await db.from('planner_subs').select('endpoint').eq('user_id', user.id).eq('endpoint', String(endpoint ?? '')).maybeSingle()) })
    if (acao === 'ligar') {
      if (typeof sub?.endpoint !== 'string' || !sub.keys?.p256dh || !sub.keys?.auth) return json({ erro: 'O celular não liberou os avisos. Tente de novo.' }, 400)
      ok(await db.from('planner_subs').upsert({ endpoint: sub.endpoint, user_id: user.id, p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }))
      return json({ avisos: await avisar(user.id, 'Lembretes ligados', 'Você vai ser avisado antes de cada atividade e, às 21h, do que ficou sem fazer.') })
    }
    if (acao === 'desligar') {
      ok(await db.from('planner_subs').delete().eq('user_id', user.id).eq('endpoint', String(endpoint ?? '')))
      return json({ ligado: false })
    }
    return json({ erro: 'Ação desconhecida' }, 400)
  } catch (e) {
    console.error('lembretes', (e as Error).message)
    return json({ erro: 'Não consegui mexer nos avisos. Tente de novo.' }, 500)
  }
})
