-- Metas da semana e do mês, sempre com o dia limite.
alter table public.goals drop constraint goals_horizon_check;
alter table public.goals add constraint goals_horizon_check check (horizon in ('semana','mes','ano','longo')),
  add constraint goals_prazo_check check (horizon not in ('semana','mes') or due is not null);

-- Meta da casa do tipo "comprar" entra sozinha na lista da casa; a nota fiscal continua obrigatória para finalizar.
alter table public.lists add column home boolean not null default false;
create unique index lists_home on public.lists (household_id) where home;
alter table public.list_items add column goal_id uuid references public.goals(id) on delete set null;
create unique index list_items_goal on public.list_items (goal_id);

create function private.is_purchase(g public.goals) returns boolean language sql immutable set search_path = '' as
$$ select g.room <> '' and g.kind = 'comprar' and g.target_value is null and not g.private $$;

create function private.add_goal_item(g public.goals) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lists (household_id, owner_id, name, home) values (g.household_id, g.owner_id, 'Itens para casa', true)
    on conflict (household_id) where home do nothing;
  insert into public.list_items (list_id, title, quantity, goal_id)
    select l.id, left(g.title, 120), g.room, g.id from public.lists l where l.household_id = g.household_id and l.home
    on conflict (goal_id) do nothing;
end $$;

create function private.goal_to_list() returns trigger
language plpgsql security definer set search_path = '' as $$
declare antes boolean := false; agora boolean := false;
begin
  if tg_op <> 'INSERT' then antes := private.is_purchase(old); end if;
  if tg_op <> 'DELETE' then agora := private.is_purchase(new); end if;
  if antes and not agora then
    delete from public.list_items where goal_id = old.id and purchase_id is null;
  elsif agora and not antes then
    if not new.done then perform private.add_goal_item(new); end if;
  elsif agora and (new.title, new.room) is distinct from (old.title, old.room) then
    update public.list_items set title = left(new.title, 120), quantity = new.room where goal_id = new.id and purchase_id is null;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger goals_list after insert or update of title, room, kind, target_value, private on public.goals
  for each row execute function private.goal_to_list();
create trigger goals_list_delete before delete on public.goals for each row execute function private.goal_to_list();

-- Finalizar a compra conclui a meta; apagar a compra reabre.
create function private.item_to_goal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.goals set done = new.purchase_id is not null where id = new.goal_id;
  return new;
end $$;
create trigger items_goal after update of purchase_id on public.list_items for each row
  when (new.goal_id is not null and new.purchase_id is distinct from old.purchase_id) execute function private.item_to_goal();

revoke execute on function private.is_purchase(public.goals), private.add_goal_item(public.goals), private.goal_to_list(), private.item_to_goal() from public, anon;

select private.add_goal_item(g) from public.goals g where private.is_purchase(g) and not g.done;
