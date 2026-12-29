-- Critics' ratings and trailers read from film pages, kept for a few hours.
begin;

create table public.film_info (
  id text primary key check (id ~ '^MV[0-9]{1,9}$'),
  info jsonb not null check (pg_column_size(info) < 8000),
  fetched_at timestamptz not null default now()
);

-- Only the film-info function reads or writes it.
alter table public.film_info enable row level security;
revoke all on public.film_info from public, anon, authenticated;
grant all on public.film_info to service_role;

commit;
