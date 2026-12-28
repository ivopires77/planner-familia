-- Avisos de movimentação no celular. As duas tabelas são só do servidor.
create table public.push_subs (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.)+(apple\.com|googleapis\.com|mozilla\.com|windows\.com)/'),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default clock_timestamp()
);
create index on public.push_subs (user_id);
create table public.server_keys (name text primary key, value text not null);
alter table public.push_subs enable row level security;
alter table public.server_keys enable row level security;
revoke all on public.push_subs, public.server_keys from anon, authenticated;
grant all on public.push_subs, public.server_keys to service_role;
-- Senha entre o relógio do banco e a função. Nasce aqui e não aparece em lugar nenhum.
insert into public.server_keys values ('cron', gen_random_uuid()::text || gen_random_uuid()::text);

-- De hora em hora, das 7h às 23h de Brasília, a função procura novidades de quem ligou os avisos.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('avisos-do-banco', '17 0-2,10-23 * * *', $c$
      select net.http_post(url := 'https://jyqieaqjwmludkfuezha.supabase.co/functions/v1/banco', body := '{"acao":"avisar"}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron', (select value from public.server_keys where name = 'cron')), timeout_milliseconds := 120000)
      where exists (select 1 from public.push_subs)
    $c$);
  end if;
end $$;
