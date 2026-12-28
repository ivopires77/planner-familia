-- Quanto das entradas do mês cada pessoa separa para pagar dívidas. Só ela vê.
create table public.fin_debt_share (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references public.profiles(user_id) on delete cascade,
  percent numeric(4,1) not null check (percent > 0 and percent <= 100),
  created_at timestamptz not null default clock_timestamp()
);
alter table public.fin_debt_share enable row level security;
create policy tudo on public.fin_debt_share for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.fin_debt_share from anon, authenticated;
grant select, delete, insert (percent), update (percent) on public.fin_debt_share to authenticated;
grant all on public.fin_debt_share to service_role;
