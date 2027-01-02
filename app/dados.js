import { SUPABASE_URL, SUPABASE_KEY } from './config.js'
import { hoje, periodo, domingo, somar } from './datas.js'

const ok = ({ data, error }) => { if (error) throw error; return data }

function real() {
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
  const funcao = (nome, falha) => async corpo => {
    const { data, error } = await sb.functions.invoke(nome, { body: corpo })
    if (error) {
      const j = await error.context?.json?.().catch(() => null)
      throw new Error(j?.erro || falha)
    }
    return data
  }
  const volta = () => location.origin + location.pathname
  // O banco devolve no máximo 1000 linhas por vez.
  const todas = async (tabela, ordem) => {
    const r = []
    for (let i = 0; ; i += 1000) {
      const p = ok(await sb.from(tabela).select('*').order(ordem).order('id').range(i, i + 999))
      r.push(...p)
      if (p.length < 1000) return r
    }
  }
  const listas = async () => {
    const [l, itens, compras] = await Promise.all([todas('lists', 'created_at'), todas('list_items', 'created_at'), todas('purchases', 'date')])
    return { listas: l, itens, compras }
  }
  const notas = sb.storage.from('notas')
  return {
    demo: false, listas,
    finalizar: async ({ lista, itens, loja, data, total, nota }, familia, eu) => {
      const caminho = `${familia}/${eu}/${crypto.randomUUID()}.${nota.type === 'application/pdf' ? 'pdf' : 'jpg'}`
      ok(await notas.upload(caminho, nota, { contentType: nota.type }))
      const { error } = await sb.rpc('finish_purchase', { list: lista, item_ids: itens, store_name: loja, bought_on: data, amount: total, receipt: caminho })
      if (error) {
        // Sem conexão não dá para saber se a compra foi gravada: nesse caso a nota fica guardada.
        if (error.code) await notas.remove([caminho])
        throw error
      }
    },
    verNota: async c => ok(await notas.createSignedUrl(c.receipt_path, 300)).signedUrl,
    apagarCompra: async c => {
      ok(await notas.remove([c.receipt_path]))
      ok(await sb.from('purchases').delete().eq('id', c.id))
    },
    sessao: async () => ok(await sb.auth.getSession()).session?.user ?? null,
    aoMudar: f => sb.auth.onAuthStateChange((ev, s) => setTimeout(() => f(ev, s?.user ?? null))),
    entrar: async (email, password) => ok(await sb.auth.signInWithPassword({ email, password })),
    cadastrar: async (email, password) => ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: volta() } })),
    recuperar: async email => ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: volta() })),
    novaSenha: async password => ok(await sb.auth.updateUser({ password })),
    sair: async () => { const { error } = await sb.auth.signOut({ scope: 'local' }); if (error) throw error },
    criarFamilia: async (n, eu) => ok(await sb.rpc('create_household', { family_name: n, my_name: eu })),
    entrarFamilia: async (c, eu) => ok(await sb.rpc('join_household', { code: c, my_name: eu })),
    carregar: async () => {
      const [h, pessoas, filhos, metas, tarefas, l] = await Promise.all([
        sb.from('households').select('*').then(ok), sb.from('profiles').select('*').order('created_at').then(ok),
        sb.from('children').select('*').order('birth_date').then(ok), todas('goals', 'created_at'), todas('tasks', 'date'), listas(),
      ])
      return { familia: h[0] ?? null, pessoas, filhos, metas, tarefas, ...l }
    },
    ocupado: async (de, ate) => ok(await sb.rpc('busy_slots', { from_date: de, to_date: ate })),
    salvar: async (t, item) => {
      const { id, ...campos } = item
      const q = id ? sb.from(t).update(campos).eq('id', id) : sb.from(t).insert(campos)
      const r = ok(await q.select())
      if (!r.length) throw new Error('Só o dono pode alterar este item')
      return r[0]
    },
    salvarVarios: async (t, ids, campos) => ok(await sb.from(t).update(campos).in('id', ids).select('id')),
    salvarNome: async (name, id) => ok(await sb.from('profiles').update({ name }).eq('user_id', id).select()),
    inserirVarios: async (t, itens) => ok(await sb.from(t).insert(itens).select()),
    apagar: async (t, id) => {
      if (!ok(await sb.from(t).delete().eq('id', id).select('id')).length) throw new Error('Só o dono pode apagar este item')
    },
    // Só as que ainda não foram feitas mudam; as de dias anteriores ficam como estão.
    salvarSerie: async (serie, depois, campos) => ok(await sb.from('tasks').update(campos).eq('series_id', serie).gt('date', depois).eq('done', false).select('id')),
    apagarSerie: async (serie, desde) => ok(await sb.from('tasks').delete().eq('series_id', serie).gte('date', desde).select('id')),
    agenda: funcao('agenda', 'Não consegui falar com o Google Agenda'), lembretes: funcao('lembretes', 'Não consegui mexer nos avisos. Tente de novo.'),
  }
}

function demonstracao() {
  const s = domingo(hoje()), ano = Number(hoje().slice(0, 4))
  let eu = 'p1', n = 100
  const T = (id, title, dia, x = {}) => ({ id, title, date: somar(s, dia), owner_id: 'p1', assignee_id: null, sphere: 'pessoal', start_time: null, end_time: null, remind_min: null, goal_id: null, child_id: null, done: false, private: false, show_busy: false, notes: '', slot: '', ...x })
  const M = (id, title, area, x = {}) => ({ id, title, area, owner_id: 'p1', sphere: 'pessoal', horizon: 'ano', year: ano, parent_id: null, child_id: null, target_value: null, current_value: 0, unit: '', room: '', kind: 'organizar', due: null, done: false, private: false, notes: '', ...x })
  const K = (id, room, title, kind, x = {}) => M(id, title, 'familia', { room, kind, due: somar(hoje(), 35), ...x })
  const b = {
    familia: { id: 'f', name: 'Nossa família', invite_code: 'DEMONSTRACAO' },
    pessoas: [{ user_id: 'p1', name: 'Pessoa 1' }, { user_id: 'p2', name: 'Pessoa 2' }],
    children: [{ id: 'c1', name: 'Filho mais velho', birth_date: `${ano - 4}-06-10`, notes: '' }, { id: 'c2', name: 'Filho mais novo', birth_date: `${ano - 1}-11-05`, notes: '' }],
    goals: [
      M('m1', 'Comprar a casa própria', 'familia', { horizon: 'longo', year: ano + 5 }),
      M('m2', 'Juntar a entrada', 'casal', { parent_id: 'm1', target_value: 20000, current_value: 6500, unit: 'R$' }),
      M('m3', 'Uma noite a dois por mês', 'casal', { target_value: 12, current_value: 5, unit: 'vezes' }),
      M('m4', 'Correr 10 km', 'pessoal'),
      M('m5', 'Curso de especialização', 'pessoal', { owner_id: 'p2', sphere: 'profissional', target_value: 8, current_value: 3, unit: 'módulos' }),
      M('m6', 'Ler uma história toda noite', 'filhos', { child_id: 'c1' }),
      M('m7', 'Festa surpresa', 'pessoal', { private: true }),
      K('k1', 'Banheiro', 'Trocar as toalhas (2x na semana)', 'organizar', { target_value: 10, current_value: 9, unit: 'vezes' }),
      K('k2', 'Banheiro', 'Colocar um difusor', 'comprar'), K('k3', 'Banheiro', 'Limpar o box', 'limpeza'),
      K('k4', 'Cozinha', 'Organizar os temperos', 'organizar'), K('k5', 'Cozinha', 'Limpar a geladeira', 'limpeza', { done: true }),
      K('k6', 'Sala de estar e jantar', 'Lavar a cortina', 'limpeza', { done: true }), K('k7', 'Quarto 2', 'Faxina', 'limpeza'),
      M('s1', 'Caminhar três vezes', 'pessoal', { horizon: 'semana', due: somar(s, 6), target_value: 3, current_value: 1 }), M('s2', 'Marcar o dentista', 'familia', { horizon: 'semana', due: somar(s, -1) }), M('s3', 'Ler um livro', 'casal', { horizon: 'mes', due: periodo('mes', hoje()).ate }),
    ],
    tasks: [
      T('t1', 'Treino de corrida', 0, { assignee_id: 'p1', start_time: '06:30', end_time: '07:15', goal_id: 'm4', done: true }),
      T('t2', 'Reunião com cliente', 1, { assignee_id: 'p1', sphere: 'profissional', start_time: '14:00', end_time: '15:00', remind_min: 30 }),
      T('t3', 'Consulta do pediatra', 2, { child_id: 'c2', start_time: '09:30', end_time: '10:15', remind_min: 60 }),
      T('t4', 'Encomendar bolo da surpresa', 3, { assignee_id: 'p1', private: true, show_busy: true, start_time: '12:00', end_time: '13:00', goal_id: 'm7' }),
      T('t5', 'Aula do curso', 3, { owner_id: 'p2', assignee_id: 'p2', sphere: 'profissional', start_time: '19:00', end_time: '21:00', goal_id: 'm5' }),
      T('t6', 'Jantar a dois', 4, { start_time: '20:00', end_time: '22:00', goal_id: 'm3' }),
      T('t8', 'Faxina', 4, { assignee_id: 'p1', slot: 'Faxina', series_id: 'demo' }), T('t9', 'Faxina', 11, { assignee_id: 'p1', slot: 'Faxina', series_id: 'demo' }),
      T('t7', 'Compras da semana', 5, { owner_id: 'p2', assignee_id: 'p1' }),
    ],
  }
  Object.assign(b, {
    lists: ['Mercado', 'Roupas', 'Utensílios', 'Manutenções'].map((name, i) => ({ id: `l${i}`, name, owner_id: 'p1', private: false })).concat({ id: 'l9', name: 'Presente', owner_id: 'p1', private: true }),
    list_items: [['l0', 'Leite', '6 caixas'], ['l0', 'Banana', '1 kg'], ['l0', 'Fralda', '1 pacote'], ['l1', 'Pijama infantil', 'Tamanho 4'], ['l3', 'Revisão do carro', ''], ['l9', 'Vinho para a surpresa', '']].map(([list_id, title, quantity], i) => ({ id: `i${i}`, list_id, title, quantity, room: '', in_cart: i === 1, purchase_id: null })),
    purchases: [],
  })
  const listas = async () => {
    const l = b.lists.filter(x => visivel(x)), ids = l.map(x => x.id)
    return structuredClone({ listas: l, itens: b.list_items.filter(x => ids.includes(x.list_id)), compras: b.purchases.filter(x => ids.includes(x.list_id)) })
  }
  // No app de verdade, quem liga a meta de compra ao item da lista é o banco.
  const fechar = (i, done) => { const m = b.goals.find(x => x.id === i.goal_id); if (m) m.done = done }
  const ligar = m => {
    const i = b.list_items.find(x => x.goal_id === m.id), compra = m.room && m.kind === 'comprar' && !m.target_value
    if (compra && !i && !m.done) b.list_items.push({ id: `n${n++}`, list_id: 'casa', title: m.title, quantity: '', room: m.room, in_cart: false, purchase_id: null, goal_id: m.id })
    else if (!compra && i && !i.purchase_id) b.list_items = b.list_items.filter(x => x !== i)
  }
  b.lists.push({ id: 'casa', name: 'Itens para casa', owner_id: 'p1', private: false, home: true })
  b.goals.forEach(ligar)
  const visivel = x => !x.private || x.owner_id === eu
  return {
    demo: true, sessao: async () => ({ id: eu }), aoMudar() {},
    trocar: () => { eu = eu === 'p1' ? 'p2' : 'p1' },
    listas,
    finalizar: async ({ lista, itens, loja, data, total, nota }) => {
      const id = `n${n++}`
      b.purchases.push({ id, list_id: lista, owner_id: eu, store: loja, date: data, total, receipt_path: nota.type === 'application/pdf' ? 'x.pdf' : 'x.jpg', url: URL.createObjectURL(nota) })
      for (const i of b.list_items) if (itens.includes(i.id)) { i.purchase_id = id; fechar(i, true) }
    },
    verNota: async c => c.url,
    apagarCompra: async c => { b.purchases = b.purchases.filter(x => x.id !== c.id); for (const i of b.list_items) if (i.purchase_id === c.id) { i.purchase_id = null; fechar(i, false) } },
    carregar: async () => structuredClone({ ...await listas(), familia: b.familia, pessoas: b.pessoas, filhos: b.children, metas: b.goals.filter(visivel), tarefas: b.tasks.filter(visivel) }),
    ocupado: async (de, ate) => b.tasks.filter(t => t.private && t.show_busy && t.start_time && t.owner_id !== eu && t.date >= de && t.date <= ate)
      .map(({ owner_id, date, start_time, end_time }) => ({ user_id: owner_id, date, start_time, end_time })),
    salvar: async (t, item) => {
      const x = b[t].find(y => y.id === item.id)
      if (x) { Object.assign(x, item); if (t === 'goals') ligar(x); return x }
      const novo = { owner_id: eu, done: false, current_value: 0, in_cart: false, room: '', purchase_id: null, ...item, id: `n${n++}` }
      b[t].push(novo); if (t === 'goals') ligar(novo); return novo
    },
    salvarVarios: async (t, ids, campos) => b[t].filter(x => ids.includes(x.id)).map(x => Object.assign(x, campos)),
    salvarSerie: async (serie, depois, campos) => b.tasks.filter(t => t.series_id === serie && t.date > depois && !t.done).map(t => Object.assign(t, campos)),
    apagarSerie: async (serie, desde) => { b.tasks = b.tasks.filter(t => t.series_id !== serie || t.date < desde) },
    lembretes: async () => { throw new Error('Os avisos só funcionam no planner publicado') },
    salvarNome: async name => { b.pessoas.find(p => p.user_id === eu).name = name },
    inserirVarios: async (t, itens) => { for (const i of itens) b[t].push({ owner_id: eu, done: false, ...i, id: `n${n++}` }) },
    apagar: async (t, id) => {
      if (t === 'lists' && b.purchases.some(p => p.list_id === id)) throw new Error('violates foreign key')
      b[t] = b[t].filter(x => x.id !== id)
    },
    agenda: async ({ acao }) => {
      if (acao === 'conectar') throw new Error('A agenda só conecta depois que o planner for publicado')
      return { conectado: false, eventos: [] }
    },
  }
}
export const api = SUPABASE_URL ? real() : demonstracao()
