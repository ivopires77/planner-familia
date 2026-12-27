// Lógica da agenda, sem dependências, para poder ser testada fora do servidor.
const maisUm = d => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)
export const idEvento = id => 'fp' + id.replaceAll('-', '')

export function evento(t, fuso) {
  const e = { id: idEvento(t.id), status: 'confirmed', summary: (t.done ? '✓ ' : '') + t.title, description: t.notes || '',
    visibility: t.private ? 'private' : 'default',
    reminders: { useDefault: false, overrides: t.remind_min == null || t.done ? [] : [{ method: 'popup', minutes: t.start_time ? t.remind_min : 240 }] } }
  if (t.start_time) {
    const ini = t.start_time.slice(0, 5)
    const fim = t.end_time?.slice(0, 5) ?? (ini >= '23:00' ? '23:59' : `${String(Number(ini.slice(0, 2)) + 1).padStart(2, '0')}${ini.slice(2)}`)
    e.start = { dateTime: `${t.date}T${ini}:00`, timeZone: fuso }
    e.end = { dateTime: `${t.date}T${fim}:00`, timeZone: fuso }
  } else { e.start = { date: t.date }; e.end = { date: maisUm(t.date) } }
  return e
}

// Só entra na agenda de alguém o que essa pessoa pode ver e tem que fazer.
export const interessa = (t, uid) => t.private ? t.owner_id === uid : !t.assignee_id || t.assignee_id === uid

export function planejar(tarefas, vinculos, uid, fuso) {
  const minhas = tarefas.filter(t => interessa(t, uid)), ids = new Set(minhas.map(t => t.id))
  const antes = new Map(vinculos.map(v => [v.task_id, v.hash]))
  return {
    gravar: minhas.map(t => ({ t, e: evento(t, fuso) })).map(x => ({ ...x, hash: JSON.stringify(x.e) })).filter(x => antes.get(x.t.id) !== x.hash),
    apagar: vinculos.filter(v => !ids.has(v.task_id)),
    novo: id => !antes.has(id),
  }
}

export async function executar(plano, google, salvarVinculo, apagarVinculo) {
  for (const { t, e, hash } of plano.gravar) {
    let r = await google(plano.novo(t.id) ? 'POST' : 'PUT', plano.novo(t.id) ? '' : `/${e.id}`, e)
    if (r.status === 409) r = await google('PUT', `/${e.id}`, e)
    else if (r.status === 404 && !plano.novo(t.id)) r = await google('POST', '', e)
    if (!r.ok) throw new Error(`Google respondeu ${r.status}`)
    await salvarVinculo(t, hash)
  }
  for (const v of plano.apagar) {
    const r = await google('DELETE', `/${idEvento(v.task_id)}`)
    if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google respondeu ${r.status}`)
    await apagarVinculo(v)
  }
}
