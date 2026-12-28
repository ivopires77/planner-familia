-- Metas da casa: o cômodo, o tipo de trabalho e o dia limite. Sem cômodo, a meta continua como antes.
alter table public.goals
  add column room text not null default '' check (length(room) <= 40),
  add column kind text not null default 'organizar' check (kind in ('organizar','limpeza','comprar')),
  add column due date;
