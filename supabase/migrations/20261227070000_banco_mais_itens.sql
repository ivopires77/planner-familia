-- Outros bancos da mesma pessoa, adicionados pelo app. O código sozinho não abre nada: precisa das chaves do servidor.
alter table public.fin_bank_owners add column extra_items text[] not null default '{}' check (cardinality(extra_items) <= 20);
