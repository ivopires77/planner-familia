-- Contas e cartões do banco cujos gastos a pessoa não quer contar no Resumo. Os lançamentos continuam guardados.
alter table public.fin_bank_owners add column hidden text[] not null default '{}' check (cardinality(hidden) <= 50);
create policy editar on public.fin_bank_owners for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant update (hidden) on public.fin_bank_owners to authenticated;
