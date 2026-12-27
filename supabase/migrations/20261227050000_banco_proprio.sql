-- Cada pessoa pode ligar o próprio banco pelo app. As chaves dela ficam só no servidor, como as do Google.
create table public.fin_bank_keys (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  client_id text not null check (length(client_id) between 1 and 200),
  client_secret text not null check (length(client_secret) between 1 and 200),
  items text[] not null check (cardinality(items) between 1 and 20),
  created_at timestamptz not null default now()
);
alter table public.fin_bank_keys enable row level security;
revoke all on public.fin_bank_keys from anon, authenticated;
grant all on public.fin_bank_keys to service_role;
-- slot vazio = usa as chaves desta tabela; 1 ou 2 = chaves nos segredos do servidor.
alter table public.fin_bank_owners alter column slot drop not null;
