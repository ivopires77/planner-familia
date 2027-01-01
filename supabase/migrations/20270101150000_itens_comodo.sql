-- A lista de compras da casa também é separada por cômodo. Antes, o cômodo ia no campo da quantidade.
alter table public.list_items add column room text not null default '' check (length(room) <= 40);
grant insert (room), update (room) on public.list_items to authenticated;
update public.list_items set room = quantity, quantity = '' where goal_id is not null;

create or replace function private.add_goal_item(g public.goals) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lists (household_id, owner_id, name, home) values (g.household_id, g.owner_id, 'Itens para casa', true)
    on conflict (household_id) where home do nothing;
  insert into public.list_items (list_id, title, room, goal_id)
    select l.id, left(g.title, 120), g.room, g.id from public.lists l where l.household_id = g.household_id and l.home
    on conflict (goal_id) do nothing;
end $$;

create or replace function private.goal_to_list() returns trigger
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
    update public.list_items set title = left(new.title, 120), room = new.room where goal_id = new.id and purchase_id is null;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
