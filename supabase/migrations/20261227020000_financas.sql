-- Finanças da casa. Tudo nasce só do dono; "shared" (da casa) aparece para os dois.
create table public.fin_cards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  name text not null check (length(name) between 1 and 40),
  closing_day int not null check (closing_day between 1 and 31),
  due_day int not null check (due_day between 1 and 31),
  remind_days int check (remind_days between 0 and 15),
  created_at timestamptz not null default clock_timestamp()
);
create table public.fin_bills (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  title text not null check (length(title) between 1 and 80),
  category text not null check (length(category) between 1 and 40),
  amount numeric(12,2) not null check (amount > 0),
  due_day int not null check (due_day between 1 and 31),
  remind_days int check (remind_days between 0 and 15),
  first_month date not null check (extract(day from first_month) = 1),
  last_month date check (extract(day from last_month) = 1 and last_month >= first_month),
  created_at timestamptz not null default clock_timestamp()
);
create table public.fin_savings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  title text not null check (length(title) between 1 and 80),
  target numeric(12,2) not null check (target > 0),
  deadline date,
  created_at timestamptz not null default clock_timestamp()
);
create table public.fin_limits (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  category text not null check (length(category) between 1 and 40),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default clock_timestamp()
);
create unique index fin_limite_casa on public.fin_limits (household_id, category) where shared;
create unique index fin_limite_meu on public.fin_limits (owner_id, category) where not shared;
-- "month" é o mês em que o dinheiro conta: no cartão, o mês em que a fatura vence.
create table public.fin_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  kind text not null check (kind in ('entrada','gasto','guardar')),
  title text not null check (length(title) between 1 and 80),
  category text not null check (length(category) between 1 and 40),
  amount numeric(12,2) not null check (amount <> 0 and (amount > 0 or kind = 'guardar')), -- negativo = retirada da economia
  date date not null,
  month date not null check (extract(day from month) = 1),
  card_id uuid references public.fin_cards(id) on delete set null,
  bill_id uuid references public.fin_bills(id) on delete set null,
  saving_id uuid references public.fin_savings(id) on delete set null,
  group_id uuid,
  part int not null default 1,
  parts int not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  check (part between 1 and parts and parts <= 60),
  unique (bill_id, month)
);
create table public.fin_invoices (
  card_id uuid not null references public.fin_cards(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  paid_on date not null,
  primary key (card_id, month)
);
create index on public.fin_cards (household_id);
create index on public.fin_cards (owner_id);
create index on public.fin_bills (household_id);
create index on public.fin_bills (owner_id);
create index on public.fin_savings (household_id);
create index on public.fin_savings (owner_id);
create index on public.fin_limits (household_id);
create index on public.fin_limits (owner_id);
create index on public.fin_entries (household_id, month);
create index on public.fin_entries (owner_id);
create index on public.fin_entries (card_id);
create index on public.fin_entries (saving_id);
create index on public.fin_entries (group_id);

-- Pagamento e depósito seguem a conta ou a economia: senão os totais dos dois não bateriam.
create function private.fin_follow_parent() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.bill_id is not null then
    select b.shared into new.shared from public.fin_bills b where b.id = new.bill_id;
    if not found then raise exception 'Conta não encontrada'; end if;
  elsif new.saving_id is not null then
    select s.shared into new.shared from public.fin_savings s where s.id = new.saving_id;
    if not found then raise exception 'Economia não encontrada'; end if;
  end if;
  if tg_op = 'INSERT' and new.card_id is not null and not exists (select 1 from public.fin_cards c where c.id = new.card_id) then
    raise exception 'Cartão não encontrado';
  end if;
  return new;
end $$;
revoke execute on function private.fin_follow_parent() from public, anon;
create trigger fin_entries_follow before insert or update on public.fin_entries for each row execute function private.fin_follow_parent();

do $$ declare t text; begin
  foreach t in array array['fin_cards','fin_bills','fin_savings','fin_limits','fin_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy tudo on public.%I for all to authenticated
      using (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())))
      with check (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())))', t);
  end loop;
end $$;
alter table public.fin_invoices enable row level security;
create policy tudo on public.fin_invoices for all to authenticated
  using (card_id in (select id from public.fin_cards)) with check (card_id in (select id from public.fin_cards));

revoke all on public.fin_cards, public.fin_bills, public.fin_savings, public.fin_limits, public.fin_entries, public.fin_invoices from anon, authenticated;
grant select, delete on public.fin_cards, public.fin_bills, public.fin_savings, public.fin_limits, public.fin_entries, public.fin_invoices to authenticated;
grant insert (card_id, month, paid_on) on public.fin_invoices to authenticated;
-- "shared" só muda depois de criado nos lançamentos; família e dono nunca.
grant insert (shared, name, closing_day, due_day, remind_days), update (name, closing_day, due_day, remind_days) on public.fin_cards to authenticated;
grant insert (shared, title, category, amount, due_day, remind_days, first_month, last_month), update (title, category, amount, due_day, remind_days, first_month, last_month) on public.fin_bills to authenticated;
grant insert (shared, title, target, deadline), update (title, target, deadline) on public.fin_savings to authenticated;
grant insert (shared, category, amount), update (category, amount) on public.fin_limits to authenticated;
grant insert (shared, kind, title, category, amount, date, month, card_id, bill_id, saving_id, group_id, part, parts), update (shared, title, category, amount, date, month, card_id) on public.fin_entries to authenticated;
grant all on public.fin_cards, public.fin_bills, public.fin_savings, public.fin_limits, public.fin_entries, public.fin_invoices to service_role;

-- Vencimentos no formato das tarefas, para a função "agenda" mandar ao Google. Só o servidor chama.
create function public.fin_due(family uuid, from_date date, to_date date)
returns table (id uuid, owner_id uuid, assignee_id uuid, title text, date date, start_time time, end_time time, remind_min int, done boolean, private boolean, notes text)
language sql stable set search_path = '' as $$
  with meses as (
    select g::date as mes, extract(day from g + interval '1 month' - interval '1 day')::int as ultimo
    from generate_series(date_trunc('month', from_date::timestamp), to_date::timestamp, interval '1 month') g
  ), v as (
    select b.id, b.owner_id, b.shared, 'Pagar: ' || b.title as title, m.mes, m.mes + least(b.due_day, m.ultimo) - 1 as dia, b.remind_days,
      exists (select 1 from public.fin_entries e where e.bill_id = b.id and e.month = m.mes) as pago
    from public.fin_bills b cross join meses m
    where b.household_id = family and b.remind_days is not null and m.mes >= b.first_month and (b.last_month is null or m.mes <= b.last_month)
    union all
    select c.id, c.owner_id, c.shared, 'Pagar fatura: ' || c.name, m.mes, m.mes + least(c.due_day, m.ultimo) - 1, c.remind_days,
      exists (select 1 from public.fin_invoices i where i.card_id = c.id and i.month = m.mes)
    from public.fin_cards c cross join meses m
    where c.household_id = family and c.remind_days is not null
      and exists (select 1 from public.fin_entries e where e.card_id = c.id and e.month = m.mes)
  )
  select md5(v.id::text || to_char(v.mes, 'YYYY-MM'))::uuid, v.owner_id, case when v.shared then null else v.owner_id end, v.title, v.dia,
    time '09:00', null::time, v.remind_days * 1440, v.pago, not v.shared, 'Finanças da casa'
  from v where v.dia between from_date and to_date
$$;
revoke execute on function public.fin_due(uuid, date, date) from public, anon, authenticated;
grant execute on function public.fin_due(uuid, date, date) to service_role;
