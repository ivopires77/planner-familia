-- De qual conta ou cartão veio, e por que ficou fora dos gastos.
alter table public.fin_bank add column source text, add column source_name text,
  add column reason text check (reason in ('fatura','propria','estorno','passagem'));
-- 13º, reembolso e cashback entram no mês, mas não na renda de sempre.
alter table public.fin_entries add column extra boolean not null default false, add check (not extra or kind = 'entrada');
grant insert (extra), update (extra) on public.fin_entries to authenticated;

-- "Sempre que o nome tiver isto, use esta categoria". Cada pessoa tem as suas.
create table public.fin_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  kind text not null check (kind in ('entrada','gasto')),
  match text not null check (match ~ '^[a-z0-9]{3,60}$'),
  category text not null check (length(category) between 1 and 40),
  shared boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  unique (owner_id, kind, match)
);
alter table public.fin_rules enable row level security;
create policy tudo on public.fin_rules for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.fin_rules from anon, authenticated;
grant select, delete, insert (kind, match, category, shared), update (category, shared) on public.fin_rules to authenticated;
grant all on public.fin_rules to service_role;

-- Agora também escolhe o mês em que conta (-1 = mês anterior, 1 = seguinte) e se a entrada é eventual.
drop function public.fin_launch(uuid[], text, text, boolean, uuid);
create function public.fin_launch(ids uuid[], new_title text, new_category text, is_shared boolean, card uuid, month_shift int default 0, is_extra boolean default false)
returns void language plpgsql set search_path = '' as $$
declare r public.fin_bank; e uuid; g uuid := gen_random_uuid(); n int := 0;
begin
  if month_shift is null or month_shift not between -1 and 1 then raise exception 'Mês inválido'; end if;
  for r in select * from public.fin_bank b where b.id = any(ids) and b.entry_id is null order by b.part for update loop
    insert into public.fin_entries (shared, kind, title, category, amount, date, month, card_id, group_id, part, parts, extra)
      values (is_shared, r.kind, trim(new_title), new_category, r.amount, r.date,
        case when r.account = 'cartao' then r.month else (r.month + make_interval(months => month_shift))::date end,
        case when r.account = 'cartao' then card end, case when r.parts > 1 then g end, r.part, r.parts, r.kind = 'entrada' and coalesce(is_extra, false))
      returning id into e;
    update public.fin_bank set entry_id = e, ignored = false where id = r.id;
    n := n + 1;
  end loop;
  if n = 0 or n <> cardinality(ids) then raise exception 'Esta compra já foi lançada. Atualize a tela.'; end if;
end $$;
revoke execute on function public.fin_launch(uuid[], text, text, boolean, uuid, int, boolean) from public, anon;
grant execute on function public.fin_launch(uuid[], text, text, boolean, uuid, int, boolean) to authenticated;
