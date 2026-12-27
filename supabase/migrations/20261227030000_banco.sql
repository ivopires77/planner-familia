-- Compras lidas do banco (só leitura). Cada pessoa vê apenas as suas, até lançar.
create table public.fin_bank_owners (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  slot int not null unique check (slot in (1, 2)), -- qual par de chaves do servidor pertence a esta pessoa
  since date not null default date_trunc('month', now() at time zone 'America/Sao_Paulo')::date,
  synced_at timestamptz
);
create table public.fin_bank (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  bank_id text not null,
  account text not null check (account in ('conta','cartao')),
  kind text not null check (kind in ('entrada','gasto')),
  title text not null check (length(title) between 1 and 80),
  category text not null,
  amount numeric(12,2) not null check (amount > 0),
  date date not null,
  month date not null check (extract(day from month) = 1),
  part int not null default 1,
  parts int not null default 1,
  purchase text, -- junta as parcelas da mesma compra
  ignored boolean not null default false,
  entry_id uuid unique references public.fin_entries(id) on delete set null, -- apagar o lançamento devolve para conferir
  created_at timestamptz not null default clock_timestamp(),
  check (part between 1 and parts and parts <= 60),
  unique (owner_id, bank_id)
);
alter table public.fin_bank_owners enable row level security;
alter table public.fin_bank enable row level security;
create policy ver on public.fin_bank_owners for select to authenticated using (user_id = (select auth.uid()));
create policy ver on public.fin_bank for select to authenticated using (owner_id = (select auth.uid()));
create policy editar on public.fin_bank for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.fin_bank_owners, public.fin_bank from anon, authenticated;
grant select on public.fin_bank_owners, public.fin_bank to authenticated;
grant update (ignored, entry_id) on public.fin_bank to authenticated;
grant all on public.fin_bank_owners, public.fin_bank to service_role;

-- Lança de uma vez a compra e as parcelas dela: ou grava tudo, ou nada.
create function public.fin_launch(ids uuid[], new_title text, new_category text, is_shared boolean, card uuid)
returns void language plpgsql set search_path = '' as $$
declare r public.fin_bank; e uuid; g uuid := gen_random_uuid(); n int := 0;
begin
  for r in select * from public.fin_bank b where b.id = any(ids) and b.entry_id is null order by b.part for update loop
    insert into public.fin_entries (shared, kind, title, category, amount, date, month, card_id, group_id, part, parts)
      values (is_shared, r.kind, trim(new_title), new_category, r.amount, r.date, r.month, case when r.account = 'cartao' then card end, case when r.parts > 1 then g end, r.part, r.parts)
      returning id into e;
    update public.fin_bank set entry_id = e, ignored = false where id = r.id;
    n := n + 1;
  end loop;
  if n = 0 or n <> cardinality(ids) then raise exception 'Esta compra já foi lançada. Atualize a tela.'; end if;
end $$;
revoke execute on function public.fin_launch(uuid[], text, text, boolean, uuid) from public, anon;
grant execute on function public.fin_launch(uuid[], text, text, boolean, uuid) to authenticated;

-- As chaves já guardadas são de quem criou a família; a segunda pessoa entra depois, com as dela.
insert into public.fin_bank_owners (user_id, slot)
  select user_id, 1 from public.profiles where (select count(*) from public.profiles) = 1;
