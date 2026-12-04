begin;
alter table public.payments
  add column if not exists gateway text not null default 'payu' check (gateway in ('payu', 'razorpay')),
  add column if not exists razorpay_order_id text unique,
  add column if not exists razorpay_payment_id text unique,
  add column if not exists plan_trackers integer,
  add column if not exists plan_days integer;
alter table public.alerts
  add column if not exists tracking_expires_at timestamptz,
  add column if not exists subscription_plan_id bigint references public.plans(id) on delete set null;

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
    alt_slug, city_code, city_name, theater_name, language, target_date,
    telegram_chat_id, tracking_expires_at
  ) values (
    p_user, a.movie_title, a.source, a.source_movie_id, a.slug, a.alt_source_movie_id,
    a.alt_slug, a.city_code, a.city_name, a.theater_name, a.language, a.target_date,
    chat, p_expires
  ) returning id into alert_id;
  return alert_id;
end;
$$;

create or replace function public.consume_plan_alert(p_user uuid, p_alert jsonb)
returns bigint language plpgsql set search_path = '' as $$
declare
  chosen public.plans;
  new_alert_id bigint;
begin
  select * into chosen from public.plans
  where user_id = p_user and expires_at > now() and trackers_used < trackers_total
  order by expires_at, id limit 1 for update;
  if not found then return null; end if;
  update public.plans set trackers_used = trackers_used + 1 where id = chosen.id;
  new_alert_id := public.insert_paid_alert(p_user, p_alert, chosen.expires_at);
  update public.alerts set subscription_plan_id = chosen.id where id = new_alert_id;
  return new_alert_id;
end;
$$;

revoke execute on function public.insert_paid_alert(uuid, jsonb, timestamptz),
  public.consume_plan_alert(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.insert_paid_alert(uuid, jsonb, timestamptz),
  public.consume_plan_alert(uuid, jsonb) to service_role;

create or replace function public.settle_razorpay_payment(p_user uuid, p_order text, p_gateway_id text, p_amount integer, p_mode text)
returns bigint language plpgsql set search_path = '' as $$
declare
  payment public.payments;
  new_alert_id bigint;
  expiry timestamptz;
  has_alert boolean;
  subscription_id bigint;
begin
  select * into payment from public.payments where razorpay_order_id = p_order and user_id = p_user for update;
  if not found or payment.gateway <> 'razorpay' or payment.amount_paise is distinct from p_amount
      or payment.payu_mode is distinct from p_mode then
    raise exception 'Payment does not match order';
  end if;
  if payment.status = 'success' then
    if payment.razorpay_payment_id is distinct from p_gateway_id then
      raise exception 'Payment does not match order';
    end if;
    return payment.alert_id;
  end if;
  has_alert := coalesce(payment.alert_payload ? 'movie_title', false);
  if payment.product_type = 'plan' then
    expiry := now() + make_interval(days => payment.plan_days);
    insert into public.plans(user_id, payment_id, trackers_total, trackers_used, expires_at)
      values (payment.user_id, payment.id, payment.plan_trackers, case when has_alert then 1 else 0 end, expiry)
      returning id into subscription_id;
  end if;
  if has_alert or payment.product_type = 'alert' then
    new_alert_id := public.insert_paid_alert(payment.user_id, payment.alert_payload, expiry);
    if subscription_id is not null then
      update public.alerts set subscription_plan_id = subscription_id where id = new_alert_id;
    end if;
  end if;
  update public.payments set status = 'success', alert_id = new_alert_id,
    razorpay_payment_id = p_gateway_id, updated_at = now() where id = payment.id;
  update public.coupons set used_count = used_count + 1 where id = payment.coupon_id;
  return new_alert_id;
end;
$$;

revoke all on function public.settle_razorpay_payment(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.settle_razorpay_payment(uuid, text, text, integer, text) to service_role;
commit;
