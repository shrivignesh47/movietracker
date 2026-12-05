begin;
alter table public.booking_email_queue add column smtp_started_at timestamptz;
alter table public.booking_email_queue drop constraint booking_email_queue_outcome_check;
alter table public.booking_email_queue add constraint booking_email_queue_outcome_check
  check (outcome in ('pending','accepted','failed','expired','cancelled','uncertain'));

create or replace function public.scanner_claim_booking_email()
returns table (id uuid, recipient text, message text, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  update public.booking_email_queue q
  set outcome = 'uncertain', recipient = null, message = null, smtp_started_at = null
  where q.outcome = 'pending' and q.smtp_started_at < now() - interval '2 minutes';
  update public.booking_email_queue q
  set outcome = 'expired', recipient = null, message = null
  where q.outcome = 'pending' and q.smtp_started_at is null and q.created_at <= now() - interval '30 minutes';
  update public.booking_email_queue q
  set outcome = 'cancelled', recipient = null, message = null
  where q.outcome = 'pending' and q.smtp_started_at is null and q.available_at <= now()
    and not exists (
      select 1 from public.alerts a join auth.users u on u.id = a.user_id
      where a.id = q.alert_id and a.is_active and a.email_notifications
        and (a.tracking_expires_at is null or a.tracking_expires_at > now())
        and u.email_confirmed_at is not null and u.email = q.recipient
    );
  return query
    with due as (
      select q.id from public.booking_email_queue q
      where q.outcome = 'pending' and q.smtp_started_at is null and q.available_at <= now()
      order by q.available_at,q.id limit 1 for update skip locked
    )
    update public.booking_email_queue q
    set smtp_started_at = now(), available_at = now() + interval '2 minutes', attempts = q.attempts + 1
    from due where q.id = due.id
    returning q.id,q.recipient,q.message,q.attempts;
end;
$$;
commit;
