-- Despesa que a pessoa tirou do Resumo, sem apagar.
alter table public.fin_entries add column hidden boolean not null default false;
grant update (hidden) on public.fin_entries to authenticated;
-- A pessoa já disse a categoria deste nome; o app não pergunta de novo.
alter table public.fin_bank add column answered boolean not null default false;
grant update (answered) on public.fin_bank to authenticated;

-- Lança tudo o que veio do banco de uma vez. O que outro aparelho já lançou é pulado.
create function public.fin_launch_many(items jsonb)
returns int language plpgsql set search_path = '' as $$
declare i jsonb; l uuid[]; n int := 0;
begin
  for i in select value from jsonb_array_elements(items) loop
    l := array(select value::uuid from jsonb_array_elements_text(i->'ids'));
    perform 1 from public.fin_bank b where b.id = any(l) order by b.id for update;
    if cardinality(l) = 0 or (select count(*) from public.fin_bank b where b.id = any(l) and b.entry_id is null and not b.ignored) <> cardinality(l) then continue; end if;
    perform public.fin_launch(l, i->>'title', i->>'category', coalesce((i->>'shared')::boolean, false), (i->>'card_id')::uuid, 0, coalesce((i->>'extra')::boolean, false));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.fin_launch_many(jsonb) from public, anon;
grant execute on function public.fin_launch_many(jsonb) to authenticated;

-- Como tudo é lançado sozinho, apagar um lançamento precisa deixar a compra ignorada; senão ela voltaria na próxima leitura.
create function private.fin_bank_deleted() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.entry_id is not null and new.entry_id is null then new.ignored := true; end if;
  return new;
end $$;
create trigger fin_bank_deleted before update of entry_id on public.fin_bank for each row execute function private.fin_bank_deleted();
