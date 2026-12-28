// Liga cada pessoa ao próprio Google Agenda. O acesso do Google fica só no servidor.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { planejar, executar } from './nucleo.js'

const env = (n: string) => Deno.env.get(n) ?? ''
const APP = env('APP_URL') || 'https://ivopires77.github.io/planner-familia/'
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const EVENTOS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const cors = { 'Access-Control-Allow-Origin': APP ? new URL(APP).origin : 'null', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Vary': 'Origin' }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const ok = ({ data, error }: any) => { if (error) throw error; return data }
class Aviso extends Error {}
// Explica por que o Google recusou, para a pessoa saber o que corrigir.
async function motivo(r: Response) {
  const e = (await r.json().catch(() => null))?.error, razao = e?.errors?.[0]?.reason ?? e?.status ?? ''
  console.error('Google recusou', r.status, razao, e?.message)
  if (/accessNotConfigured|SERVICE_DISABLED/.test(razao) || /has not been used|is disabled/.test(e?.message ?? '')) return 'A Google Calendar API ainda não está ativa no projeto do Google que gerou a chave.'
  if (/insufficient/i.test(razao)) return 'Faltou a permissão da agenda. Desconecte, conecte de novo e marque a caixinha.'
  return `O Google Agenda recusou o pedido (${r.status}). Tente de novo em alguns minutos.`
}

const pedirToken = (p: Record<string, string>) => fetch('https://oauth2.googleapis.com/token', {
  method: 'POST', body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...p }),
})
async function acesso(c: any): Promise<string | null> {
  const r = await pedirToken({ grant_type: 'refresh_token', refresh_token: c.refresh_token })
  const j = await r.json()
  if (j.error === 'invalid_grant') { ok(await db.from('google_tokens').delete().eq('user_id', c.user_id)); return null }
  if (!r.ok) throw new Error('Falha ao renovar acesso')
  return j.access_token
}
async function sincronizar(c: any, familia: string) {
  const token = await acesso(c)
  if (!token) throw new Aviso('O Google pediu para conectar de novo. Vá em Ajustes.')
  const desde = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)
  const paginas = async (q: () => any) => {
    const r: any[] = []
    for (let i = 0; ; i += 1000) { const p = ok(await q().range(i, i + 999)); r.push(...p); if (p.length < 1000) return r }
  }
  // Quem ligou os lembretes do Planner já é avisado por ele; o Google não avisa de novo.
  const temLembrete = !!ok(await db.from('planner_subs').select('endpoint').eq('user_id', c.user_id).limit(1)).length
  const tarefas = (await paginas(() => db.from('tasks').select('*').eq('household_id', familia).gte('date', desde).order('id'))).map(t => temLembrete ? { ...t, remind_min: null } : t)
  // Vencimentos do app de finanças, até três meses à frente.
  tarefas.push(...ok(await db.rpc('fin_due', { family: familia, from_date: desde, to_date: new Date(Date.now() + 92 * 864e5).toISOString().slice(0, 10) })))
  const vinculos = await paginas(() => db.from('calendar_links').select('*').eq('user_id', c.user_id).gte('date', desde).order('task_id'))
  await executar(planejar(tarefas, vinculos, c.user_id, c.timezone),
    async (method: string, caminho: string, corpo?: unknown) => {
      const r = await fetch(EVENTOS + caminho, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined })
      if (!r.ok && ![404, 409, 410].includes(r.status)) throw new Aviso(await motivo(r))
      return r
    },
    async (t: any, hash: string) => { ok(await db.from('calendar_links').upsert({ user_id: c.user_id, task_id: t.id, date: t.date, hash })) },
    async (v: any) => { ok(await db.from('calendar_links').delete().eq('user_id', c.user_id).eq('task_id', v.task_id)) })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace('Bearer ', ''))
    if (!user) return json({ erro: 'Entre na sua conta' }, 401)
    const perfil = ok(await db.from('profiles').select('household_id').eq('user_id', user.id).maybeSingle())
    if (!perfil) return json({ erro: 'Entre em uma família primeiro' }, 403)
    const b = await req.json()
    const meu = ok(await db.from('google_tokens').select('*').eq('user_id', user.id).maybeSingle())

    if (b.acao === 'conectar') {
      if (!env('GOOGLE_CLIENT_ID') || !APP) throw new Aviso('O Google Agenda ainda não foi configurado')
      try { new Intl.DateTimeFormat('pt-BR', { timeZone: b.fuso }) } catch { throw new Aviso('Fuso horário inválido') }
      const state = crypto.randomUUID() + crypto.randomUUID()
      ok(await db.from('google_states').delete().eq('user_id', user.id))
      ok(await db.from('google_states').insert({ state, user_id: user.id, timezone: b.fuso || 'America/Sao_Paulo' }))
      return json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: APP, response_type: 'code', scope: 'https://www.googleapis.com/auth/calendar.events', access_type: 'offline', prompt: 'consent', state }) })
    }
    if (b.acao === 'concluir') {
      // O state precisa ser da mesma pessoa logada: impede ligar a agenda à conta errada.
      const [s] = ok(await db.from('google_states').delete().eq('state', String(b.state)).eq('user_id', user.id).gt('expires_at', new Date().toISOString()).select())
      if (!s) throw new Aviso('O pedido expirou. Tente conectar de novo.')
      const j = await (await pedirToken({ grant_type: 'authorization_code', code: String(b.code), redirect_uri: APP })).json()
      if (!j.refresh_token || !j.scope?.includes('calendar.events')) throw new Aviso('Marque a permissão da agenda na tela do Google e tente de novo')
      ok(await db.from('google_tokens').upsert({ user_id: user.id, refresh_token: j.refresh_token, timezone: s.timezone }))
      ok(await db.from('calendar_links').delete().eq('user_id', user.id))
      return json({ conectado: true })
    }
    if (b.acao === 'desconectar') {
      if (meu) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: meu.refresh_token }) }).catch(() => null)
      ok(await db.from('google_tokens').delete().eq('user_id', user.id))
      return json({ conectado: false })
    }
    if (b.acao === 'eventos') {
      const token = meu && await acesso(meu)
      if (!token) return json({ conectado: false, eventos: [] })
      const r = await fetch(`${EVENTOS}?` + new URLSearchParams({ timeMin: b.de, timeMax: b.ate, singleEvents: 'true', orderBy: 'startTime', maxResults: '250' }), { headers: { Authorization: `Bearer ${token}` } })
      if (!r.ok) return json({ conectado: true, eventos: [], erro: await motivo(r) })
      const nossos = /^fp[0-9a-f]{32}$/
      return json({ conectado: true, eventos: (await r.json()).items.filter((e: any) => !nossos.test(e.id) && e.start).map((e: any) => ({ titulo: e.summary ?? 'Sem título', dia_todo: !!e.start.date, inicio: e.start.date ?? e.start.dateTime, fim: e.end.date ?? e.end.dateTime })) })
    }
    if (b.acao === 'sincronizar') {
      const membros = ok(await db.from('profiles').select('user_id').eq('household_id', perfil.household_id)).map((p: any) => p.user_id)
      const contas = ok(await db.from('google_tokens').select('*').in('user_id', membros))
      const r = await Promise.allSettled(contas.map((c: any) => sincronizar(c, perfil.household_id)))
      let erro: string | undefined
      r.forEach((x, i) => { if (x.status === 'rejected') { console.error('sincronizar', x.reason?.message); if (contas[i].user_id === user.id) erro = x.reason instanceof Aviso ? x.reason.message : 'O Google Agenda não respondeu. Tente atualizar em Ajustes.' } })
      return json({ erro })
    }
    return json({ erro: 'Ação desconhecida' }, 400)
  } catch (e) {
    if (e instanceof Aviso) return json({ erro: e.message }, 400)
    console.error((e as Error).message)
    return json({ erro: 'Algo deu errado. Tente de novo.' }, 500)
  }
})
