begin;

alter table public.alert_delivery_evidence
  add column queued_message text,
  add column next_attempt_at timestamptz,
  add column sending_at timestamptz,
  add column send_attempts integer not null default 0;
alter table public.scanner_state add column telegram_retry_at timestamptz;

create index scanner_waiting_order on public.alerts (last_checked_at asc nulls first, id)
  where is_active and status is distinct from 'triggered';
create index scanner_delivery_due on public.alert_delivery_evidence (next_attempt_at, id)
  where outcome = 'pending' and queued_message is not null and sending_at is null;
create index scanner_delivery_sending on public.alert_delivery_evidence (sending_at)
  where outcome = 'pending' and queued_message is not null and sending_at is not null;

create function public.scanner_due_alerts(p_before timestamptz, p_limit integer, p_user_id uuid default null)
returns setof public.alerts language sql stable set search_path = '' as $$
  select a.* from public.alerts a
  where a.is_active and a.status is distinct from 'triggered'
    and (p_user_id is null or a.user_id = p_user_id)
    and (a.tracking_expires_at is null or a.tracking_expires_at > now())
    and (a.last_checked_at is null or a.last_checked_at < p_before)
    and not exists (select 1 from public.alert_delivery_evidence e where e.alert_id = a.id)
  order by a.last_checked_at asc nulls first, a.id
  limit greatest(1, least(p_limit, 250));
$$;

create function public.scanner_mark_checked(p_checks jsonb)
returns void language sql set search_path = '' as $$
  update public.alerts a
  set last_checked_at = clock_timestamp(), last_check_note = checked.note
  from jsonb_to_recordset(p_checks) as checked(id bigint, note text)
  where a.id = checked.id and a.is_active and a.status is distinct from 'triggered'
    and not exists (select 1 from public.alert_delivery_evidence e where e.alert_id = a.id);
$$;

create function public.scanner_enqueue_delivery(p_alert_id bigint, p_platform text, p_message text)
returns uuid language plpgsql set search_path = '' as $$
declare
  recipient bigint;
  receipt_id uuid;
begin
  select coalesce(l.telegram_chat_id, p.telegram_chat_id) into recipient
  from public.alerts a
  left join public.telegram_links l on l.user_id = a.user_id
  left join public.profiles p on p.id = a.user_id
  where a.id = p_alert_id;

  receipt_id := public.reserve_alert_delivery(p_alert_id, recipient, p_platform);
  if receipt_id is null then return null; end if;

  if recipient is null then
    perform public.finish_alert_delivery(receipt_id, 'not_linked', null, null, null);
    return null;
  end if;
  update public.alert_delivery_evidence
  set queued_message = p_message, next_attempt_at = clock_timestamp()
  where id = receipt_id;
  update public.alerts
  set last_checked_at = clock_timestamp(), last_check_note = 'Booking open. Telegram delivery queued.'
  where id = p_alert_id;
  return receipt_id;
end;
$$;

create function public.scanner_claim_deliveries(p_limit integer)
returns table (id uuid, chat_id bigint, message text, attempts integer, skip_reason text)
language sql volatile set search_path = '' as $$
  with scan_clock as materialized (select clock_timestamp() as cutoff), per_chat as (
    select distinct on (telegram_chat_id) e.id, e.next_attempt_at
    from public.alert_delivery_evidence e
    where e.outcome = 'pending' and e.queued_message is not null and e.sending_at is null
      and e.next_attempt_at <= (select cutoff from scan_clock)
      and not exists (select 1 from public.scanner_state s where s.telegram_retry_at > (select cutoff from scan_clock))
    order by telegram_chat_id, e.next_attempt_at, e.id
  ), due as (
    select e.id from public.alert_delivery_evidence e join per_chat q on q.id = e.id
    order by q.next_attempt_at, e.id
    limit greatest(1, least(p_limit, 20))
    for update of e skip locked
  ), claimed as (
    update public.alert_delivery_evidence e
    set sending_at = clock_timestamp(), send_attempts = e.send_attempts + 1
    from due
    where e.id = due.id and e.sending_at is null
    returning e.*
  )
  select c.id, c.telegram_chat_id, c.queued_message, c.send_attempts,
         case when not coalesce(a.is_active and (a.tracking_expires_at is null or a.tracking_expires_at > now()), false)
           then 'inactive'
           when c.telegram_chat_id is distinct from coalesce(l.telegram_chat_id, p.telegram_chat_id) then 'not_linked'
           else null end
  from claimed c
  left join public.alerts a on a.id = c.alert_id and a.user_id = c.user_id
  left join public.telegram_links l on l.user_id = c.user_id
  left join public.profiles p on p.id = c.user_id;
$$;

create function public.scanner_complete_delivery(
  p_id uuid, p_outcome text, p_message_id bigint, p_sent_at timestamptz, p_error_code integer,
  p_retry_after integer
)
returns void language plpgsql set search_path = '' as $$
begin
  if p_outcome = 'inactive' then
    -- The alert was paused, removed or expired before we attempted delivery.
    -- Remove only the unsent reservation, so a resumed alert can check again.
    delete from public.alert_delivery_evidence where id = p_id and outcome = 'pending'
      and queued_message is not null and sending_at is not null;
  elsif p_retry_after is not null and p_error_code = 429 then
    update public.scanner_state
    set telegram_retry_at = greatest(telegram_retry_at, clock_timestamp() + make_interval(secs => greatest(1, p_retry_after)));
    update public.alert_delivery_evidence
    set sending_at = null, next_attempt_at = clock_timestamp() + make_interval(secs => greatest(1, p_retry_after)),
        telegram_error_code = 429
    where id = p_id and outcome = 'pending' and sending_at is not null;
  else
    perform public.finish_alert_delivery(p_id, p_outcome, p_message_id, p_sent_at, p_error_code);
    update public.alert_delivery_evidence
    set queued_message = null, next_attempt_at = null, sending_at = null
    where id = p_id and outcome <> 'pending';
  end if;
end;
$$;

create function public.scanner_recover_deliveries()
returns void language plpgsql set search_path = '' as $$
declare receipt_id uuid;
begin
  -- A crashed send may have reached Telegram. Never send it a second time.
  for receipt_id in
    select e.id from public.alert_delivery_evidence e
    where e.outcome = 'pending' and e.queued_message is not null
      and e.sending_at < now() - interval '5 minutes'
    limit 100 for update skip locked
  loop
    perform public.scanner_complete_delivery(receipt_id, 'uncertain', null, null, null, null);
  end loop;
end;
$$;

create function public.scanner_queue_health()
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'queued', count(*),
    'oldest_at', min(e.attempted_at),
    'retry_at', (select s.telegram_retry_at from public.scanner_state s where s.telegram_retry_at > now())
  )
  from public.alert_delivery_evidence e
  where e.outcome = 'pending' and e.queued_message is not null;
$$;

revoke all on function public.scanner_due_alerts(timestamptz, integer, uuid), public.scanner_mark_checked(jsonb),
  public.scanner_enqueue_delivery(bigint, text, text), public.scanner_claim_deliveries(integer),
  public.scanner_complete_delivery(uuid, text, bigint, timestamptz, integer, integer),
  public.scanner_recover_deliveries(), public.scanner_queue_health() from public, anon, authenticated;
grant execute on function public.scanner_due_alerts(timestamptz, integer, uuid), public.scanner_mark_checked(jsonb),
  public.scanner_enqueue_delivery(bigint, text, text), public.scanner_claim_deliveries(integer),
  public.scanner_complete_delivery(uuid, text, bigint, timestamptz, integer, integer),
  public.scanner_recover_deliveries(), public.scanner_queue_health() to service_role;

revoke all on function public.scanner_try_lock(text), public.scanner_unlock(text, integer)
  from public, anon, authenticated;
grant execute on function public.scanner_try_lock(text), public.scanner_unlock(text, integer) to service_role;

commit;
