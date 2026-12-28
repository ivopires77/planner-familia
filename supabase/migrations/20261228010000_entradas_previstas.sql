-- Dinheiro que entra todo mês. O app mostra como previsto até a entrada de verdade chegar.
create table public.fin_incomes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  title text not null check (length(title) between 1 and 80),
  category text not null check (length(category) between 1 and 40),
  amount numeric(12,2) not null check (amount > 0),
  due_day int not null check (due_day between 1 and 31),
  match text not null check (match ~ '^[a-z0-9]{3,60}$'), -- pedaço do nome que reconhece a entrada quando ela chega
  created_at timestamptz not null default clock_timestamp()
);
create index on public.fin_incomes (household_id);
create index on public.fin_incomes (owner_id);
alter table public.fin_incomes enable row level security;
create policy tudo on public.fin_incomes for all to authenticated
  using (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())));
revoke all on public.fin_incomes from anon, authenticated;
grant select, delete, insert (shared, title, category, amount, due_day, match), update (title, category, amount, due_day, match) on public.fin_incomes to authenticated;
grant all on public.fin_incomes to service_role;
