begin;

create table public.alert_delivery_evidence (
  id uuid primary key default gen_random_uuid(),
  -- The record survives tracker removal but follows account deletion.
  alert_id bigint not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  movie_title text not null,
  city text not null,
  theatre text,
  language text,
  show_date text,
  platform text,
  tracker_created_at timestamptz,
  transaction_id text,
  amount_paise integer,
  payment_mode text,
  attempted_at timestamptz not null default clock_timestamp(),
  telegram_chat_id bigint,
  outcome text not null default 'pending'
    check (outcome in ('pending','sent','failed','not_linked','not_configured','uncertain')),
  telegram_message_id bigint,
  telegram_sent_at timestamptz,
  telegram_error_code integer,
  acknowledged_at timestamptz
);
create index alert_delivery_evidence_user_idx on public.alert_delivery_evidence(user_id, alert_id);
alter table public.alert_delivery_evidence enable row level security;
revoke all on public.alert_delivery_evidence from public, anon, authenticated;
grant select, insert, update on public.alert_delivery_evidence to service_role;

create or replace function public.reserve_alert_delivery(p_alert_id bigint, p_chat_id bigint, p_platform text)
returns uuid language plpgsql set search_path = '' as $$
declare
  tracker public.alerts;
  payment public.payments;
  evidence_id uuid;
begin
  select * into tracker from public.alerts where id = p_alert_id
    and is_active and status is distinct from 'triggered'
    and (tracking_expires_at is null or tracking_expires_at > now()) for update;
  if not found then return null; end if;

  select pay.* into payment from public.payments pay
    where pay.user_id = tracker.user_id and pay.status = 'success'
      and (pay.alert_id = tracker.id or pay.id = (
        select plan.payment_id from public.plans plan where plan.id = tracker.subscription_plan_id
      ))
    order by pay.id desc limit 1;

  insert into public.alert_delivery_evidence (
    alert_id, user_id, movie_title, city, theatre, language, show_date, platform,
    tracker_created_at, transaction_id, amount_paise, payment_mode, telegram_chat_id
  ) values (
    tracker.id, tracker.user_id, tracker.movie_title, coalesce(tracker.city_name, tracker.city_code),
    tracker.theater_name, tracker.language, tracker.target_date, p_platform,
    tracker.created_at, payment.txnid, payment.amount_paise, payment.payu_mode, p_chat_id
  ) on conflict (alert_id) do nothing
  returning id into evidence_id;
  return evidence_id;
end;
$$;

create or replace function public.finish_alert_delivery(
  p_id uuid, p_outcome text, p_message_id bigint, p_sent_at timestamptz, p_error_code integer
)
returns void language plpgsql set search_path = '' as $$
declare receipt public.alert_delivery_evidence;
begin
  if p_outcome = 'pending' or (p_outcome = 'sent' and (p_message_id is null or p_sent_at is null)) then
    raise exception 'Invalid Telegram result';
  end if;
  update public.alert_delivery_evidence
  set outcome = p_outcome, telegram_message_id = coalesce(p_message_id, telegram_message_id),
      telegram_sent_at = p_sent_at, telegram_error_code = p_error_code
  where id = p_id and outcome = 'pending'
    and (p_message_id is null or telegram_message_id is null or telegram_message_id = p_message_id)
  returning * into receipt;
  if not found then return; end if;
  update public.alerts
  set status = 'triggered',
      telegram_delivery = case when receipt.outcome = 'uncertain' then null else receipt.outcome end,
      last_notified_at = receipt.telegram_sent_at, last_checked_at = clock_timestamp(), last_check_note = null
  where id = receipt.alert_id and user_id = receipt.user_id;
end;
$$;

create or replace function public.acknowledge_alert_delivery(p_id uuid, p_chat_id bigint, p_message_id bigint)
returns boolean language plpgsql set search_path = '' as $$
begin
  update public.alert_delivery_evidence
  set acknowledged_at = coalesce(acknowledged_at, clock_timestamp()),
      telegram_message_id = coalesce(telegram_message_id, p_message_id)
  where id = p_id and telegram_chat_id = p_chat_id and p_message_id > 0
    and (telegram_message_id is null or telegram_message_id = p_message_id)
    and outcome in ('pending','uncertain','sent');
  return found;
end;
$$;

-- Query either one alert or the delivery history of one explicit account.
create or replace function public.admin_alert_delivery_report(p_user_id uuid, p_alert_id bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.is_superadmin() then
    raise exception 'Superadmin access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'email', p.email,
    'alerts', coalesce((
      select jsonb_agg(rows.data order by rows.alert_id desc)
      from (
        select e.alert_id, jsonb_build_object(
          'alert_id', e.alert_id, 'movie', e.movie_title, 'city', e.city, 'theatre', e.theatre,
          'language', e.language, 'show_date', e.show_date, 'platform', e.platform,
          'created_at', e.tracker_created_at, 'attempted_at', e.attempted_at,
          'outcome', e.outcome, 'message_id', e.telegram_message_id, 'sent_at', e.telegram_sent_at,
          'acknowledged_at', e.acknowledged_at, 'error_code', e.telegram_error_code,
          'transaction_id', e.transaction_id, 'amount_paise', e.amount_paise, 'payment_mode', e.payment_mode
        ) as data from public.alert_delivery_evidence e
        where e.user_id = p.id and (p_alert_id is null or e.alert_id = p_alert_id)
        union all
        select a.id, jsonb_build_object(
          'alert_id', a.id, 'movie', a.movie_title, 'city', coalesce(a.city_name, a.city_code),
          'theatre', a.theater_name, 'language', a.language, 'show_date', a.target_date,
          'created_at', a.created_at, 'tracker_status', a.status, 'tracking_source', a.source,
          'scanner_notified_at', a.last_notified_at, 'outcome', 'unverified'
        ) from public.alerts a
        where a.user_id = p.id and (p_alert_id is null or a.id = p_alert_id)
          and not exists (select 1 from public.alert_delivery_evidence e where e.alert_id = a.id)
      ) rows
    ), '[]'::jsonb)
  ) into result from public.profiles p where p.id = p_user_id;

  return result;
end;
$$;

revoke execute on function public.reserve_alert_delivery(bigint, bigint, text),
  public.finish_alert_delivery(uuid, text, bigint, timestamptz, integer),
  public.acknowledge_alert_delivery(uuid, bigint, bigint),
  public.admin_alert_delivery_report(uuid, bigint) from public, anon, authenticated;
grant execute on function public.reserve_alert_delivery(bigint, bigint, text),
  public.finish_alert_delivery(uuid, text, bigint, timestamptz, integer),
  public.acknowledge_alert_delivery(uuid, bigint, bigint) to service_role;
grant execute on function public.admin_alert_delivery_report(uuid, bigint) to authenticated;

commit;
