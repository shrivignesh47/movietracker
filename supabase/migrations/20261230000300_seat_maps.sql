-- Seat maps shared between visitors, so a busy page asks the feed once a minute per show.
begin;

create table public.seat_maps (
  show_key text primary key check (length(show_key) <= 200),
  layout jsonb,
  fetched_at timestamptz,
  tried_at timestamptz not null default now(),
  loading boolean not null default false
);
create index seat_maps_tried_at_idx on public.seat_maps (tried_at);

-- True for the one request that should load this show now. Everyone else uses
-- the saved map. The 'paused' row holds the time until which nobody may ask.
create function public.claim_seat_map(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.seat_maps where show_key = 'paused' and tried_at > now()) then
    return false;
  end if;
  insert into public.seat_maps as saved (show_key, tried_at, loading) values (p_key, now(), true)
  on conflict (show_key) do update set tried_at = now(), loading = true
    where saved.tried_at < now() - interval '15 seconds'
      and (saved.fetched_at is null or saved.fetched_at < now() - interval '60 seconds');
  return found;
end;
$$;

-- Only the bookmyshow-seat-layout function reads or writes seat maps.
alter table public.seat_maps enable row level security;
revoke all on public.seat_maps from public, anon, authenticated;
grant all on public.seat_maps to service_role;
revoke all on function public.claim_seat_map(text) from public, anon, authenticated;
grant execute on function public.claim_seat_map(text) to service_role;

commit;
