begin;

alter table public.alerts
  add column if not exists telegram_delivery text,
  add column if not exists triggered_platform text,
  add column if not exists delivery_acknowledged_at timestamptz,
  add column if not exists email_accepted_at timestamptz,
  add column if not exists email_delivery text;
grant select (telegram_delivery, triggered_platform, delivery_acknowledged_at, email_accepted_at, email_delivery)
  on public.alerts to authenticated;

create function public.tracker_show_cutoff(p_date text)
returns timestamptz language sql stable set search_path = '' as $$
  select case when p_date ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(p_date, 'date')
    then ((p_date::date + 1)::timestamp at time zone 'Asia/Kolkata') end;
$$;

create function public.set_tracker_show_cutoff()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.tracking_expires_at := least(new.tracking_expires_at, public.tracker_show_cutoff(new.target_date::text));
  if new.tracking_expires_at <= now() then
    new.is_active := false;
    if new.status is distinct from 'triggered' then new.status := 'expired'; end if;
  end if;
  return new;
end;
$$;

create trigger enforce_tracker_show_cutoff
before insert or update of target_date, tracking_expires_at, is_active on public.alerts
for each row execute function public.set_tracker_show_cutoff();

update public.alerts
set tracking_expires_at = public.tracker_show_cutoff(target_date::text)
where public.tracker_show_cutoff(target_date::text) is not null
  and (tracking_expires_at is null or tracking_expires_at > public.tracker_show_cutoff(target_date::text));

create index if not exists alerts_tracker_expiry_due
  on public.alerts (tracking_expires_at, id)
  where status is distinct from 'triggered' and status is distinct from 'expired';

create function public.scanner_expire_trackers(p_user_id uuid default null)
returns void language sql set search_path = '' as $$
  with due as (
    select id from public.alerts
    where status is distinct from 'triggered' and status is distinct from 'expired'
      and tracking_expires_at <= now() and (p_user_id is null or user_id = p_user_id)
    order by tracking_expires_at, id
    limit 500 for update skip locked
  )
  update public.alerts a set status = 'expired', is_active = false, last_check_note = null
  from due where a.id = due.id;
$$;

revoke execute on function public.scanner_expire_trackers(uuid) from public, anon, authenticated;
grant execute on function public.scanner_expire_trackers(uuid) to service_role;

create function public.sync_tracker_telegram_receipt()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.outcome = 'pending' and new.acknowledged_at is null then return new; end if;
  update public.alerts
  set status = 'triggered',
      triggered_platform = coalesce(new.platform, triggered_platform),
      telegram_delivery = case
        when new.outcome = 'sent' or new.acknowledged_at is not null then 'sent'
        when new.outcome in ('failed', 'not_linked', 'not_configured') then new.outcome
        else null end,
      last_notified_at = coalesce(new.telegram_sent_at, last_notified_at),
      delivery_acknowledged_at = coalesce(new.acknowledged_at, delivery_acknowledged_at),
      last_check_note = null
  where id = new.alert_id and user_id = new.user_id;
  return new;
end;
$$;

create trigger sync_tracker_telegram_receipt
after insert or update of outcome, acknowledged_at, telegram_sent_at on public.alert_delivery_evidence
for each row execute function public.sync_tracker_telegram_receipt();

create or replace function public.finish_alert_delivery(
  p_id uuid, p_outcome text, p_message_id bigint, p_sent_at timestamptz, p_error_code integer
)
returns void language plpgsql set search_path = '' as $$
begin
  if p_outcome = 'pending' or (p_outcome = 'sent' and (p_message_id is null or p_sent_at is null)) then
    raise exception 'Invalid Telegram result';
  end if;
  update public.alert_delivery_evidence
  set outcome = p_outcome, telegram_message_id = coalesce(p_message_id, telegram_message_id),
      telegram_sent_at = coalesce(p_sent_at, telegram_sent_at), telegram_error_code = p_error_code
  where id = p_id
    and (outcome = 'pending' or (p_outcome = 'sent' and outcome = 'uncertain'))
    and (p_message_id is null or telegram_message_id is null or telegram_message_id = p_message_id);
end;
$$;

-- Older interrupted sends may have reached Telegram. Preserve their history without retrying them.
update public.alert_delivery_evidence
set outcome = 'uncertain', queued_message = null, next_attempt_at = null, sending_at = null
where outcome = 'pending' and (
  sending_at < now() - interval '5 minutes'
  or (queued_message is null and attempted_at < now() - interval '5 minutes')
);

-- Replay current evidence through the same sync used by the scanner.
update public.alert_delivery_evidence set outcome = outcome
where outcome <> 'pending' or acknowledged_at is not null;

update public.alerts set status = 'triggered', last_check_note = null
where last_notified_at is not null and status is distinct from 'triggered';

create function public.sync_tracker_email_receipt()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.outcome = 'accepted' and old.outcome is distinct from new.outcome then
    update public.alerts
    set status = 'triggered', email_delivery = 'accepted', email_accepted_at = clock_timestamp(),
        triggered_platform = coalesce(triggered_platform, (
          select platform from public.alert_delivery_evidence where alert_id = new.alert_id
        )), last_check_note = null
    where id = new.alert_id;
  end if;
  return new;
end;
$$;

create trigger sync_tracker_email_receipt
after update of outcome on public.booking_email_queue
for each row execute function public.sync_tracker_email_receipt();

update public.alerts a
set status = 'triggered', email_delivery = 'accepted', last_check_note = null,
    triggered_platform = coalesce(a.triggered_platform, e.platform)
from public.booking_email_queue q left join public.alert_delivery_evidence e on e.alert_id = q.alert_id
where q.alert_id = a.id and q.outcome = 'accepted';

select public.scanner_expire_trackers(null);
notify pgrst, 'reload schema';
commit;
