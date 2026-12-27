-- Listas de compras e manutenções. Finalizar uma compra exige a nota fiscal.
create table public.lists (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.my_household() references public.households(id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles(user_id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  private boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  store text not null check (length(store) between 1 and 80),
  date date not null,
  total numeric(12,2) not null check (total >= 0),
  receipt_path text not null unique,
  created_at timestamptz not null default now()
);
create table public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  quantity text not null default '' check (length(quantity) <= 40),
  in_cart boolean not null default false,
  purchase_id uuid references public.purchases(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.lists (household_id);
create index on public.lists (owner_id);
create index on public.purchases (list_id);
create index on public.purchases (owner_id);
create index on public.list_items (list_id);
create index on public.list_items (purchase_id);

create trigger lists_owner before update on public.lists for each row execute function private.freeze_owner();
-- Uma lista compartilhada não pode virar privada: esconderia itens e notas do outro.
create function private.keep_shared() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.private and not old.private then
    raise exception 'Uma lista compartilhada não pode virar privada. Crie uma nova.';
  end if;
  return new;
end $$;
create trigger lists_shared before update on public.lists for each row execute function private.keep_shared();

alter table public.lists enable row level security;
alter table public.list_items enable row level security;
alter table public.purchases enable row level security;

create policy ver on public.lists for select to authenticated
  using (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())));
create policy criar on public.lists for insert to authenticated
  with check (household_id = (select private.my_household()) and owner_id = (select auth.uid()));
create policy editar on public.lists for update to authenticated
  using (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())))
  with check (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())));
create policy apagar on public.lists for delete to authenticated
  using (household_id = (select private.my_household()) and (not private or owner_id = (select auth.uid())));

-- As consultas a "lists" abaixo já passam pela regra de privacidade da lista.
create policy ver on public.list_items for select to authenticated
  using (list_id in (select id from public.lists));
create policy criar on public.list_items for insert to authenticated
  with check (list_id in (select id from public.lists));
create policy editar on public.list_items for update to authenticated
  using (purchase_id is null and list_id in (select id from public.lists))
  with check (purchase_id is null and list_id in (select id from public.lists));
create policy apagar on public.list_items for delete to authenticated
  using (purchase_id is null and list_id in (select id from public.lists));
create policy ver on public.purchases for select to authenticated
  using (list_id in (select id from public.lists));
create policy apagar on public.purchases for delete to authenticated
  using (list_id in (select id from public.lists));

revoke all on public.lists, public.list_items, public.purchases from anon, authenticated;
grant select, delete on public.lists, public.list_items, public.purchases to authenticated;
grant insert (name, private), update (name, private) on public.lists to authenticated;
grant insert (list_id, title, quantity), update (title, quantity, in_cart) on public.list_items to authenticated;
-- Compras não têm permissão de inserção: só finish_purchase cria, e ela confere a nota.
grant all on public.lists, public.list_items, public.purchases to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notas', 'notas', false, 10485760, array['image/jpeg', 'application/pdf']);

-- Caminho: família/pessoa/arquivo. Quem enviou vê; o outro vê se a compra for visível para ele.
create policy notas_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'notas' and (storage.foldername(name))[1] = (select private.my_household())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy notas_ver on storage.objects for select to authenticated
  using (bucket_id = 'notas' and ((storage.foldername(name))[2] = (select auth.uid())::text
    or name in (select receipt_path from public.purchases)));
create policy notas_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'notas' and ((storage.foldername(name))[2] = (select auth.uid())::text
    or name in (select receipt_path from public.purchases)));

create function public.finish_purchase(list uuid, item_ids uuid[], store_name text, bought_on date, amount numeric, receipt text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p uuid; n int;
begin
  if not exists (select 1 from public.lists l where l.id = list and l.household_id = private.my_household()
      and (not l.private or l.owner_id = auth.uid())) then
    raise exception 'Lista não encontrada';
  end if;
  if receipt is null or receipt not like private.my_household()::text || '/' || auth.uid()::text || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'notas' and o.name = receipt) then
    raise exception 'A nota fiscal é obrigatória';
  end if;
  if coalesce(cardinality(item_ids), 0) = 0 then raise exception 'Marque pelo menos um item'; end if;
  insert into public.purchases (list_id, owner_id, store, date, total, receipt_path)
    values (list, auth.uid(), trim(store_name), bought_on, amount, receipt) returning id into p;
  update public.list_items set purchase_id = p, in_cart = true
    where id = any(item_ids) and list_id = list and purchase_id is null;
  get diagnostics n = row_count;
  if n <> cardinality(item_ids) then raise exception 'A lista mudou. Confira os itens e tente de novo.'; end if;
  return p;
end $$;
revoke execute on function public.finish_purchase(uuid, uuid[], text, date, numeric, text) from public, anon;
grant execute on function public.finish_purchase(uuid, uuid[], text, date, numeric, text) to authenticated;
revoke execute on function private.keep_shared() from public, anon;

-- Toda família nova já começa com as listas básicas.
create function private.seed_lists() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.lists where household_id = new.household_id) then
    insert into public.lists (household_id, owner_id, name)
    select new.household_id, new.user_id, n from unnest(array['Mercado','Roupas','Utensílios','Manutenções']) n;
  end if;
  return new;
end $$;
revoke execute on function private.seed_lists() from public, anon;
create trigger profiles_lists after insert on public.profiles for each row execute function private.seed_lists();
