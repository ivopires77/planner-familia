-- Plano para quitar dívidas, na ordem de pagamento. Marcar como paga não cria gasto: o pagamento já chega pelo banco.
create table public.fin_debts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  shared boolean not null default false,
  position int not null default 1 check (position between 1 and 999),
  title text not null check (length(title) between 1 and 80),
  full_amount numeric(12,2) not null check (full_amount > 0),
  settle_amount numeric(12,2) check (settle_amount > 0), -- vazio = ainda a negociar
  parts int not null default 1 check (parts between 1 and 120),
  paid_parts int not null default 0 check (paid_parts between 0 and parts),
  due_month date check (extract(day from due_month) = 1),
  due_day int check (due_day is null or (due_day between 1 and 31 and due_month is not null)),
  how text not null default '' check (length(how) <= 200),
  status text not null default '' check (length(status) <= 80),
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default clock_timestamp()
);
create index on public.fin_debts (household_id);
create index on public.fin_debts (owner_id);
alter table public.fin_debts enable row level security;
create policy tudo on public.fin_debts for all to authenticated
  using (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (shared or owner_id = (select auth.uid())));
revoke all on public.fin_debts from anon, authenticated;
grant select, delete, insert (shared, position, title, full_amount, settle_amount, parts, paid_parts, due_month, due_day, how, status, note),
  update (position, title, full_amount, settle_amount, parts, paid_parts, due_month, due_day, how, status, note) on public.fin_debts to authenticated;
grant all on public.fin_debts to service_role;
