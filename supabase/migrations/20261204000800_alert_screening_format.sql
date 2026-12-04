begin;
alter table public.alerts
  add column if not exists screening_format text check (screening_format in ('2D', '3D'));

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
    alt_slug, city_code, city_name, theater_name, language, target_date, screening_format,
    telegram_chat_id, tracking_expires_at
  ) values (
    p_user, a.movie_title, a.source, a.source_movie_id, a.slug, a.alt_source_movie_id,
    a.alt_slug, a.city_code, a.city_name, a.theater_name, a.language, a.target_date, a.screening_format,
    chat, p_expires
  ) returning id into alert_id;
  return alert_id;
end;
$$;
commit;
