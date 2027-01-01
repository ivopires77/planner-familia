-- Vaga fixa: um dia que se repete, mas com a atividade escolhida a cada vez. Enquanto o título for o nome da vaga, falta escolher.
alter table public.tasks add column slot text not null default '' check (length(slot) <= 200);

create or replace function public.due_reminders(agora timestamptz default now())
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
  vencem as (select * from antes a where a.hora <= agora and a.hora > agora - interval '10 minutes' and a.hora >= a.created_at),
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
  from vencem a, l where a.start_time is not null
  union all
  -- As atividades sem horário do dia seguinte chegam juntas, em um aviso só.
  select a.user_id, case count(*) when 1 then min(a.id::text)::uuid else a.user_id end, a.hora, case count(*) when 1 then min(a.title) else 'Amanhã: ' || count(*) || ' atividades' end,
    case count(*) when 1 then 'Amanhã' else array_to_string((array_agg(a.title order by a.created_at, a.title))[1:3], ', ') || case when count(*) > 3 then ' e mais ' || count(*) - 3 else '' end end
  from vencem a where a.start_time is null group by a.user_id, a.hora
  union all
  select p.user_id, p.user_id, f.hora, case count(*) when 1 then 'Ficou 1 coisa sem fazer hoje' else 'Ficaram ' || count(*) || ' coisas sem fazer hoje' end,
    array_to_string((array_agg(p.title order by p.ordem, p.title))[1:3], ', ') || case when count(*) > 3 then ' e mais ' || count(*) - 3 else '' end || '. Toque para marcar ou mudar o dia.'
  from pendentes p, fim f where f.hora <= agora and f.hora > agora - interval '10 minutes'
  group by p.user_id, f.hora
$$;
