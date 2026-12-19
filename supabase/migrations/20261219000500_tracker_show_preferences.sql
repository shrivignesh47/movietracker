begin;

alter table public.alerts add column time_window text
  check (time_window in ('morning', 'afternoon', 'evening', 'night'));
alter table public.alerts add column bms_language_event_code text
  check (bms_language_event_code ~ '^ET[0-9]+$');
grant select (time_window, bms_language_event_code) on public.alerts to authenticated;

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
    telegram_chat_id, tracking_expires_at, time_window, bms_language_event_code
  ) values (
    p_user, a.movie_title, a.source, a.source_movie_id, a.slug, a.alt_source_movie_id,
    a.alt_slug, a.city_code, a.city_name, a.theater_name, a.language, a.target_date, a.screening_format,
    coalesce(a.email_notifications, false), chat, p_expires, a.time_window, a.bms_language_event_code
  ) returning id into alert_id;
  return alert_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
