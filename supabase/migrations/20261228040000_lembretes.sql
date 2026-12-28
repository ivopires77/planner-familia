-- Tarefas que se repetem: cada dia é uma linha, e a série junta todas.
alter table public.tasks add column series_id uuid;
create index on public.tasks (series_id, date);

-- Aparelhos que recebem os lembretes do Planner. Só o servidor lê; os do Finanças ficam em push_subs.
create table public.planner_subs (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.)+(apple\.com|googleapis\.com|mozilla\.com|windows\.com)/'),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default clock_timestamp()
);
create index on public.planner_subs (user_id);
-- O que já foi avisado, para nunca repetir.
create table public.reminder_log (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  ref uuid not null, -- a tarefa, ou a própria pessoa no lembrete do fim do dia
  due_at timestamptz not null,
  primary key (user_id, ref, due_at)
);
alter table public.planner_subs enable row level security;
alter table public.reminder_log enable row level security;
revoke all on public.planner_subs, public.reminder_log from anon, authenticated;
grant all on public.planner_subs, public.reminder_log to service_role;

-- Lembretes que vencem agora (com 10 minutos de folga), só para quem ligou os avisos.
create function public.due_reminders(agora timestamptz default now())
returns table (user_id uuid, ref uuid, due_at timestamptz, title text, body text)
language sql stable set search_path = '' as $$
  with l as (select (agora at time zone 'America/Sao_Paulo')::date as dia),
  gente as (select p.user_id, p.household_id from public.profiles p where exists (select 1 from public.planner_subs s where s.user_id = p.user_id)),
  minhas as (
    select g.user_id, t.* from gente g join public.tasks t on t.household_id = g.household_id and not t.done
      and case when t.private then t.owner_id = g.user_id else t.assignee_id is null or t.assignee_id = g.user_id end
    where t.date between (select dia from l) and (select dia from l) + 29
  ),
  antes as (
    -- Sem horário, o aviso chega às 20h do dia anterior.
    select m.*, case when m.start_time is null then (m.date - 1 + time '20:00') at time zone 'America/Sao_Paulo'
      else (m.date + m.start_time) at time zone 'America/Sao_Paulo' - m.remind_min * interval '1 minute' end as hora
    from minhas m where m.remind_min is not null
  ),
  pendentes as (
    select m.user_id, m.title, coalesce(m.start_time, time '23:59') as ordem from minhas m where m.date = (select dia from l)
    union all
    select g.user_id, case when m.room <> '' then m.room || ': ' else '' end || m.title, time '23:59:59'
    from gente g join public.goals m on m.household_id = g.household_id and m.due = (select dia from l) and not m.done
      and (m.target_value is null or m.current_value < m.target_value) and (m.owner_id = g.user_id or m.area <> 'pessoal')
  ),
  fim as (select (dia + time '21:00') at time zone 'America/Sao_Paulo' as hora from l)
  select a.user_id, a.id, a.hora, a.title,
    case a.date - l.dia when 0 then 'Hoje' when 1 then 'Amanhã' else to_char(a.date, 'DD/MM') end || coalesce(' às ' || to_char(a.start_time, 'HH24:MI'), '')
  from antes a, l where a.hora <= agora and a.hora > agora - interval '10 minutes' and a.hora >= a.created_at
  union all
  select p.user_id, p.user_id, f.hora, case count(*) when 1 then 'Ficou 1 coisa sem fazer hoje' else 'Ficaram ' || count(*) || ' coisas sem fazer hoje' end,
    array_to_string((array_agg(p.title order by p.ordem, p.title))[1:3], ', ') || case when count(*) > 3 then ' e mais ' || count(*) - 3 else '' end || '. Toque para marcar ou mudar o dia.'
  from pendentes p, fim f where f.hora <= agora and f.hora > agora - interval '10 minutes'
  group by p.user_id, f.hora
$$;
-- Entrega cada lembrete uma vez só, mesmo com duas chamadas juntas.
create function public.claim_reminders(agora timestamptz default now())
returns table (user_id uuid, title text, body text)
language sql volatile set search_path = '' as $$
  delete from public.reminder_log where due_at < agora - interval '2 days';
  with r as materialized (select * from public.due_reminders(agora)),
  novos as (insert into public.reminder_log select r.user_id, r.ref, r.due_at from r on conflict do nothing returning *)
  select r.user_id, r.title, r.body from r join novos n on n.user_id = r.user_id and n.ref = r.ref and n.due_at = r.due_at;
$$;
revoke execute on function public.due_reminders(timestamptz), public.claim_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.due_reminders(timestamptz), public.claim_reminders(timestamptz) to service_role;

-- A cada 5 minutos; a função só é chamada quando há o que avisar.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('lembretes-do-planner', '*/5 * * * *', $c$
      select net.http_post(url := 'https://jyqieaqjwmludkfuezha.supabase.co/functions/v1/lembretes', body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron', (select value from public.server_keys where name = 'cron')), timeout_milliseconds := 60000)
      where exists (select 1 from public.due_reminders() r where not exists (select 1 from public.reminder_log g where g.user_id = r.user_id and g.ref = r.ref and g.due_at = r.due_at))
    $c$);
  end if;
end $$;
