-- Orçamento do mês: quanto a pessoa planeja gastar, item por item. Vale todo mês, até o mês final.
create table public.fin_budget (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  title text not null check (length(title) between 1 and 80),
  category text not null check (length(category) between 1 and 40),
  amount numeric(12,2) not null check (amount > 0),
  first_month date not null check (extract(day from first_month) = 1),
  last_month date check (extract(day from last_month) = 1 and last_month >= first_month),
  note text not null default '' check (length(note) <= 300),
  base_month date check (extract(day from base_month) = 1), -- mês do banco que serviu de base
  history jsonb not null default '[]', -- as compras daquele mês: dia, nome e valor
  created_at timestamptz not null default clock_timestamp()
);
create index on public.fin_budget (household_id);
create index on public.fin_budget (owner_id);
alter table public.fin_budget enable row level security;
create policy tudo on public.fin_budget for all to authenticated
  using (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())));
revoke all on public.fin_budget from anon, authenticated;
grant select, delete, insert (shared, title, category, amount, first_month, last_month, note), update (title, category, amount, last_month, note) on public.fin_budget to authenticated;
grant all on public.fin_budget to service_role;
