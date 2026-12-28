-- A hora que o banco informa ajuda a lembrar onde foi a compra no débito, que vem sem o nome da loja.
alter table public.fin_bank add column hour text check (hour ~ '^[0-2]\d:[0-5]\d$');
