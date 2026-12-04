begin;
alter table public.alerts add column email_notifications boolean not null default false;

create table public.booking_email_queue (
  id uuid primary key default gen_random_uuid(),
  alert_id bigint not null unique references public.alerts(id) on delete cascade,
  recipient text,
  message text,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  outcome text not null default 'pending' check (outcome in ('pending','accepted','failed','expired','cancelled')),
  provider_id text
);
alter table public.booking_email_queue enable row level security;
revoke all on public.booking_email_queue from public, anon, authenticated;
grant select, insert, update on public.booking_email_queue to service_role;
create index booking_email_due on public.booking_email_queue(available_at,id) where outcome = 'pending';

create or replace function public.insert_paid_alert(p_user uuid, p_alert jsonb, p_expires timestamptz)
returns bigint language plpgsql set search_path = '' as $$
declare
  a public.alerts;
  chat bigint;
  alert_id bigint;
begin
  a := jsonb_populate_record(null::public.alerts, p_alert);
  select telegram_chat_id into chat from public.telegram_links where user_id = p_user;
  insert into public.alerts (
    user_id, movie_title, source, source_movie_id, slug, alt_source_movie_id,
    alt_slug, city_code, city_name, theater_name, language, target_date, screening_format, email_notifications,
    telegram_chat_id, tracking_expires_at
  ) values (
    p_user, a.movie_title, a.source, a.source_movie_id, a.slug, a.alt_source_movie_id,
    a.alt_slug, a.city_code, a.city_name, a.theater_name, a.language, a.target_date, a.screening_format, coalesce(a.email_notifications, false),
    chat, p_expires
  ) returning id into alert_id;
  return alert_id;
end;
$$;
create function public.scanner_enqueue_booking(p_alert_id bigint, p_platform text, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare receipt uuid;
begin
  -- Serialize with Telegram reservation and create both records atomically.
  perform 1 from public.alerts where id = p_alert_id for update;
  if not found or exists (select 1 from public.alert_delivery_evidence where alert_id = p_alert_id) then
    return null;
  end if;
  receipt := public.scanner_enqueue_delivery(p_alert_id,p_platform,p_message);
  insert into public.booking_email_queue(alert_id,recipient,message)
  select a.id,u.email,p_message
  from public.alerts a join auth.users u on u.id = a.user_id
  where a.id = p_alert_id and a.email_notifications and u.email_confirmed_at is not null and u.email is not null
    and exists (select 1 from public.alert_delivery_evidence where alert_id = a.id)
  on conflict (alert_id) do nothing;
  return receipt;
end;
$$;

create function public.scanner_claim_booking_email()
returns table (id uuid, recipient text, message text, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  update public.booking_email_queue q
  set outcome = 'expired', recipient = null, message = null
  where q.outcome = 'pending' and q.created_at <= now() - interval '30 minutes';
  update public.booking_email_queue q
  set outcome = 'cancelled', recipient = null, message = null
  where q.outcome = 'pending' and q.available_at <= now()
    and not exists (
      select 1 from public.alerts a join auth.users u on u.id = a.user_id
      where a.id = q.alert_id and a.is_active and a.email_notifications
        and (a.tracking_expires_at is null or a.tracking_expires_at > now())
        and u.email_confirmed_at is not null and u.email = q.recipient
    );
  return query
    with due as (
      select q.id from public.booking_email_queue q
      where q.outcome = 'pending' and q.available_at <= now()
      order by q.available_at,q.id limit 1 for update skip locked
    )
    update public.booking_email_queue q
    set available_at = now() + interval '2 minutes', attempts = q.attempts + 1
    from due where q.id = due.id
    returning q.id,q.recipient,q.message,q.attempts;
end;
$$;

revoke all on function public.scanner_enqueue_booking(bigint,text,text), public.scanner_claim_booking_email()
  from public, anon, authenticated;
grant execute on function public.scanner_enqueue_booking(bigint,text,text), public.scanner_claim_booking_email()
  to service_role;
commit;
