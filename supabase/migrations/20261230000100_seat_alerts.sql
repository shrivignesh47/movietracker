-- One Telegram message when good seats together open for one show.
begin;

create table public.seat_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id text not null check (session_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  city text not null check (city ~ '^[a-z0-9-]{1,80}$'),
  venue_code text not null check (venue_code ~ '^[A-Za-z0-9_-]{1,80}$'),
  event_code text not null check (event_code ~ '^MV[0-9]+$'),
  district_context jsonb not null check (pg_column_size(district_context) < 2000),
  movie_title text not null check (length(movie_title) between 1 and 160),
  theatre_name text not null check (length(theatre_name) between 1 and 160),
  show_date date not null,
  show_time text not null check (length(show_time) between 1 and 12),
  starts_at timestamptz not null,
  seats smallint not null check (seats between 1 and 6),
  status text not null default 'watching'
    check (status in ('watching', 'sending', 'sent', 'uncertain', 'failed', 'expired')),
  attempts smallint not null default 0,
  last_checked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index seat_alerts_one_per_show on public.seat_alerts (user_id, session_id, show_date, seats)
  where status in ('watching', 'sending');
create index seat_alerts_due on public.seat_alerts (last_checked_at nulls first) where status = 'watching';

-- Browsers can read and remove their own; only the server creates or changes one.
alter table public.seat_alerts enable row level security;
revoke all on public.seat_alerts from public, anon, authenticated;
grant select (id, user_id, movie_title, theatre_name, show_date, show_time, seats, status, created_at)
  on public.seat_alerts to authenticated;
grant delete on public.seat_alerts to authenticated;
grant all on public.seat_alerts to service_role;
create policy "Users read own seat alerts" on public.seat_alerts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users delete own seat alerts" on public.seat_alerts
  for delete to authenticated using (user_id = (select auth.uid()));

-- Returns the alert id, or null when the account already watches three shows.
create function public.create_seat_alert(p_user uuid, p_alert jsonb)
returns bigint language plpgsql set search_path = '' as $$
declare
  a public.seat_alerts := jsonb_populate_record(null::public.seat_alerts, p_alert);
  found_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('seat_alerts:' || p_user, 0));
  select id into found_id from public.seat_alerts
  where user_id = p_user and session_id = a.session_id and show_date = a.show_date and seats = a.seats
    and status in ('watching', 'sending');
  if found_id is not null then return found_id; end if;
  if (select count(*) from public.seat_alerts
      where user_id = p_user and status = 'watching' and starts_at > now()) >= 3 then
    return null;
  end if;
  insert into public.seat_alerts (user_id, session_id, city, venue_code, event_code, district_context,
    movie_title, theatre_name, show_date, show_time, starts_at, seats)
  values (p_user, a.session_id, a.city, a.venue_code, a.event_code, a.district_context,
    a.movie_title, a.theatre_name, a.show_date, a.show_time, a.starts_at, a.seats)
  returning id into found_id;
  return found_id;
end;
$$;

-- Hands each due alert to one run only; a crashed run frees it two minutes later.
create function public.claim_seat_alerts(p_limit integer)
returns setof public.seat_alerts language plpgsql set search_path = '' as $$
begin
  update public.seat_alerts set status = 'expired' where status = 'watching' and starts_at <= now();
  return query
    with due as (
      select id from public.seat_alerts
      where status = 'watching' and (last_checked_at is null or last_checked_at < now() - interval '110 seconds')
      order by last_checked_at nulls first, id
      limit p_limit for update skip locked
    )
    update public.seat_alerts s set last_checked_at = now() from due where s.id = due.id returning s.*;
end;
$$;

revoke execute on function public.create_seat_alert(uuid, jsonb), public.claim_seat_alerts(integer)
  from public, anon, authenticated;
grant execute on function public.create_seat_alert(uuid, jsonb), public.claim_seat_alerts(integer) to service_role;

-- Reuses the existing scanner job's address and secret, so no secret is written here.
do $$
declare scanner text;
begin
  if to_regclass('cron.job') is null then return; end if;
  execute $q$select command from cron.job where jobname = 'check-alerts-every-minute'$q$ into scanner;
  if scanner is null or position('/check-alerts' in scanner) = 0 then
    raise exception 'The check-alerts schedule was not found';
  end if;
  execute 'select cron.schedule($1, $2, $3)'
    using 'seat-alerts-every-two-minutes', '*/2 * * * *', replace(scanner, '/check-alerts', '/seat-alerts');
end;
$$;

notify pgrst, 'reload schema';
commit;
