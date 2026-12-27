-- Planner da família: tabelas e regras de privacidade.
create schema if not exists private;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  invite_code text not null unique default upper(left(replace(gen_random_uuid()::text, '-', ''), 12)),
  created_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  created_at timestamptz not null default now()
);

create function private.my_household() returns uuid
language sql stable security definer set search_path = '' as
$$ select household_id from public.profiles where user_id = (select auth.uid()) $$;

create table public.children (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  birth_date date,
  notes text not null default ''
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  area text not null check (area in ('pessoal','casal','familia','filhos')),
  sphere text not null default 'pessoal' check (sphere in ('pessoal','profissional')),
  horizon text not null check (horizon in ('ano','longo')),
  year int not null check (year between 2000 and 2200),
  parent_id uuid references public.goals(id) on delete set null,
  child_id uuid references public.children(id) on delete set null,
  target_value numeric check (target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  unit text not null default '',
  done boolean not null default false,
  private boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  check (not private or area = 'pessoal')
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  assignee_id uuid references public.profiles(user_id) on delete cascade, -- nulo = os dois
  title text not null check (length(title) between 1 and 200),
  sphere text not null default 'pessoal' check (sphere in ('pessoal','profissional')),
  date date not null,
  start_time time,
  end_time time,
  remind_min int check (remind_min between 0 and 40320),
  goal_id uuid references public.goals(id) on delete set null,
  child_id uuid references public.children(id) on delete set null,
  done boolean not null default false,
  private boolean not null default false,
  show_busy boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  check (not private or (assignee_id is not null and assignee_id = owner_id)),
  check (end_time is null or (start_time is not null and end_time > start_time))
);

-- Só a função "agenda" (service role) acessa estas três.
create table public.google_tokens (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  refresh_token text not null,
  timezone text not null
);
create table public.google_states (
  state text primary key,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  timezone text not null,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create table public.calendar_links (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  task_id uuid not null, -- sem FK: precisamos lembrar do evento depois que a tarefa é apagada
  date date not null,
  hash text not null,
  primary key (user_id, task_id)
);

create index on public.profiles (household_id);
create index on public.children (household_id);
create index on public.goals (household_id);
create index on public.goals (owner_id);
create index on public.goals (parent_id);
create index on public.goals (child_id);
create index on public.tasks (household_id, date);
create index on public.tasks (owner_id);
create index on public.tasks (assignee_id);
create index on public.tasks (goal_id);
create index on public.tasks (child_id);
create index on public.google_states (user_id);

-- Dono e família nunca mudam, senão alguém poderia tomar o item do outro.
create function private.freeze_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id <> old.owner_id or new.household_id <> old.household_id then
    raise exception 'O dono do item não pode ser alterado';
  end if;
  return new;
end $$;
create trigger goals_owner before update on public.goals for each row execute function private.freeze_owner();
create trigger tasks_owner before update on public.tasks for each row execute function private.freeze_owner();

alter table public.households enable row level security;
alter table public.profiles enable row level security;
alter table public.children enable row level security;
alter table public.goals enable row level security;
alter table public.tasks enable row level security;
alter table public.google_tokens enable row level security;
alter table public.google_states enable row level security;
alter table public.calendar_links enable row level security;

create policy ver on public.households for select to authenticated
  using (id = (select private.my_household()));

create policy ver on public.profiles for select to authenticated
  using (household_id = (select private.my_household()));
create policy editar on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy tudo on public.children for all to authenticated
  using (household_id = (select private.my_household()))
  with check (household_id = (select private.my_household()));

create policy ver on public.goals for select to authenticated
  using (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())));
create policy criar on public.goals for insert to authenticated
  with check (household_id = (select private.my_household()) and owner_id = (select auth.uid()));
create policy editar on public.goals for update to authenticated
  using (household_id = (select private.my_household()) and (owner_id = (select auth.uid()) or area <> 'pessoal'))
  with check (household_id = (select private.my_household()) and (owner_id = (select auth.uid()) or area <> 'pessoal'));
create policy apagar on public.goals for delete to authenticated
  using (household_id = (select private.my_household()) and (owner_id = (select auth.uid()) or area <> 'pessoal'));

create policy ver on public.tasks for select to authenticated
  using (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())));
create policy criar on public.tasks for insert to authenticated
  with check (household_id = (select private.my_household()) and owner_id = (select auth.uid()));
create policy editar on public.tasks for update to authenticated
  using (household_id = (select private.my_household()) and (owner_id = (select auth.uid())
    or (not private and (assignee_id is null or assignee_id = (select auth.uid())))))
  with check (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())));
create policy apagar on public.tasks for delete to authenticated
  using (household_id = (select private.my_household()) and (owner_id = (select auth.uid())
    or (not private and (assignee_id is null or assignee_id = (select auth.uid())))));

-- Horários ocupados do outro: nunca devolve título nem qualquer outro detalhe.
create function public.busy_slots(from_date date, to_date date)
returns table (user_id uuid, date date, start_time time, end_time time)
language sql stable security definer set search_path = '' as $$
  select t.owner_id, t.date, t.start_time, t.end_time
  from public.tasks t
  where t.household_id = private.my_household()
    and t.owner_id <> auth.uid()
    and t.private and t.show_busy and t.start_time is not null
    and t.date between from_date and to_date
$$;

-- O app é de uma família só: quem cria primeiro fecha a porta; o segundo entra com o código.
create function public.create_household(family_name text, my_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro'; end if;
  perform pg_advisory_xact_lock(7201);
  if exists (select 1 from public.households) then
    raise exception 'A família já foi criada. Use o código de convite.';
  end if;
  insert into public.households (name) values (trim(family_name)) returning id into h;
  insert into public.profiles (user_id, household_id, name) values (auth.uid(), h, trim(my_name));
  return h;
end $$;

create function public.join_household(code text, my_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro'; end if;
  perform pg_advisory_xact_lock(7201);
  select id into h from public.households where invite_code = upper(trim(code));
  if h is null then raise exception 'Código de convite inválido'; end if;
  if (select count(*) from public.profiles where household_id = h) >= 2 then
    raise exception 'Esta família já tem as duas pessoas';
  end if;
  insert into public.profiles (user_id, household_id, name) values (auth.uid(), h, trim(my_name));
  return h;
end $$;

revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated, service_role;
grant select on public.households, public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;
grant select, insert, update, delete on public.children, public.goals, public.tasks to authenticated;
grant all on all tables in schema public to service_role;

grant usage on schema private to authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on function private.my_household() to authenticated, service_role;
revoke execute on function public.busy_slots(date, date), public.create_household(text, text), public.join_household(text, text) from public, anon;
grant execute on function public.busy_slots(date, date), public.create_household(text, text), public.join_household(text, text) to authenticated;
