begin;
alter table public.coupons drop constraint if exists coupons_check;
alter table public.coupons drop constraint if exists coupons_value_check;
alter table public.coupons add constraint coupons_value_check
  check (value > 0 and (discount_type <> 'percent' or value <= 100));
alter table public.payments drop constraint if exists payments_amount_paise_check;
alter table public.payments add constraint payments_amount_paise_check
  check (amount_paise >= 100 or (amount_paise = 0 and coupon_id is not null));
alter table public.coupons add column if not exists applies_to text not null default 'all'
  check (applies_to in ('all', 'alert', 'plan', 'booster', 'extra_movie'));
alter table public.movie_pricing add column if not exists included_in_plans boolean not null default true;
grant update (included_in_plans) on public.movie_pricing to authenticated;
alter table public.payments add column if not exists tracker_offer jsonb;
alter table public.plans add column if not exists trackers_per_movie integer check (trackers_per_movie between 1 and 100);
alter table public.plans add column if not exists booster_movie_key text;
alter table public.plans add column if not exists offer_name text;
alter table public.plans add column if not exists allowed_movie_keys text[];

create table public.plan_movies (
  plan_id bigint not null references public.plans(id) on delete cascade,
  movie_key text not null,
  movie_title text not null,
  primary key (plan_id, movie_key)
);
alter table public.plan_movies enable row level security;
grant select on public.plan_movies to authenticated;
grant all on public.plan_movies to service_role;
create policy "Read owned plan movies" on public.plan_movies for select to authenticated using (
  exists (select 1 from public.plans where id = plan_movies.plan_id and user_id = auth.uid())
);
create index if not exists alerts_subscription_movie_idx
  on public.alerts (subscription_plan_id, (regexp_replace(lower(movie_title), '[^a-z0-9]', '', 'g')));

create function public.tracker_plan_quote(p_user uuid, p_key text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  p record;
  chosen jsonb;
  capped boolean := false;
  has_package boolean := false;
begin
  for p in
    select plans.*,
      exists(select 1 from public.plan_movies m where m.plan_id = plans.id and m.movie_key = p_key) as claimed,
      (select count(*) from public.alerts a where a.subscription_plan_id = plans.id
        and regexp_replace(lower(a.movie_title), '[^a-z0-9]', '', 'g') = p_key) as used
    from public.plans where user_id = p_user and expires_at > now() and cancelled_at is null
      and (booster_movie_key is null or booster_movie_key = p_key)
      and (allowed_movie_keys is null or p_key = any(allowed_movie_keys))
    order by (booster_movie_key is not null), claimed desc, expires_at, id
  loop
    has_package := has_package or (p.trackers_per_movie is not null and p.booster_movie_key is null);
    if p.trackers_per_movie is null and p.trackers_used < p.trackers_total then
      chosen := jsonb_build_object('id', p.id, 'used', p.trackers_used, 'total', p.trackers_total, 'expires_at', p.expires_at);
      exit;
    elsif p.trackers_per_movie is not null then
      if p.claimed or p.booster_movie_key is not null then
        if p.used < p.trackers_per_movie then
          chosen := jsonb_build_object('id', p.id, 'used', p.used, 'total', p.trackers_per_movie, 'expires_at', p.expires_at);
          exit;
        end if;
        capped := true;
      elsif p.trackers_used < p.trackers_total and chosen is null and not capped then
        chosen := jsonb_build_object('id', p.id, 'used', 0, 'total', p.trackers_per_movie, 'expires_at', p.expires_at);
      end if;
    end if;
  end loop;
  return jsonb_build_object('plan', chosen, 'movie_limit_reached', capped,
    'movie_package_exhausted', has_package and chosen is null and not capped);
end;
$$;

create function public.attach_package_alert(p_user uuid, p_alert jsonb, p_plan bigint)
returns bigint language plpgsql set search_path = '' as $$
declare
  chosen public.plans;
  alert_id bigint;
  k text := regexp_replace(lower(p_alert->>'movie_title'), '[^a-z0-9]', '', 'g');
begin
  select * into strict chosen from public.plans where id = p_plan and user_id = p_user for update;
  if chosen.trackers_per_movie is null then
    update public.plans set trackers_used = trackers_used + 1 where id = p_plan;
  else
    insert into public.plan_movies(plan_id, movie_key, movie_title)
      values(p_plan, k, p_alert->>'movie_title') on conflict do nothing;
    if found then update public.plans set trackers_used = trackers_used + 1 where id = p_plan; end if;
  end if;
  alert_id := public.insert_paid_alert(p_user, p_alert, chosen.expires_at);
  update public.alerts set subscription_plan_id = p_plan where id = alert_id;
  return alert_id;
end;
$$;

create or replace function public.consume_plan_alert(p_user uuid, p_alert jsonb)
returns bigint language plpgsql set search_path = '' as $$
declare
  k text := regexp_replace(lower(p_alert->>'movie_title'), '[^a-z0-9]', '', 'g');
  plan_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if exists (select 1 from public.settings where key = 'tracker_free_access' and value = 'true'::jsonb) then
    return public.insert_paid_alert(p_user, p_alert, null);
  end if;
  if exists (select 1 from public.movie_pricing where movie_key = k and is_active and not included_in_plans) then
    return null;
  end if;
  plan_id := (public.tracker_plan_quote(p_user, k)->'plan'->>'id')::bigint;
  if plan_id is null then return null; end if;
  perform 1 from public.plans where id = plan_id and cancelled_at is null and expires_at > now() for update;
  if not found then return null; end if;
  return public.attach_package_alert(p_user, p_alert, plan_id);
end;
$$;

create function public.fulfil_tracker_payment(p_payment public.payments)
returns bigint language plpgsql set search_path = '' as $$
declare
  new_plan bigint;
  per_movie integer := (p_payment.tracker_offer->>'trackers_per_movie')::integer;
  booster_key text := case when p_payment.tracker_offer->>'kind' in ('booster', 'extra_movie') then p_payment.movie_key end;
  movie_keys text[];
begin
  if p_payment.product_type = 'plan' then
    if jsonb_typeof(p_payment.tracker_offer->'movie_keys') = 'array' then
      select array_agg(value) into movie_keys from jsonb_array_elements_text(p_payment.tracker_offer->'movie_keys');
    end if;
    insert into public.plans(user_id, payment_id, trackers_total, expires_at, trackers_per_movie, booster_movie_key, offer_name, allowed_movie_keys)
      values (p_payment.user_id, p_payment.id, p_payment.plan_trackers,
        now() + make_interval(days => p_payment.plan_days), per_movie, booster_key, p_payment.tracker_offer->>'name', movie_keys)
      returning id into new_plan;
  end if;
  if p_payment.alert_payload ? 'movie_title' then
    if new_plan is not null then
      return public.attach_package_alert(p_payment.user_id, p_payment.alert_payload, new_plan);
    end if;
    return public.insert_paid_alert(p_payment.user_id, p_payment.alert_payload, null);
  end if;
  return null;
end;
$$;

create or replace function public.settle_razorpay_payment(p_user uuid, p_order text, p_gateway_id text, p_amount integer, p_mode text)
returns bigint language plpgsql set search_path = '' as $$
declare
  payment public.payments;
  new_alert bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  select * into payment from public.payments where razorpay_order_id = p_order and user_id = p_user for update;
  if not found or payment.gateway <> 'razorpay' or payment.amount_paise is distinct from p_amount
      or payment.payu_mode is distinct from p_mode or p_amount < 100 then
    raise exception 'Payment does not match order';
  end if;
  if payment.status = 'success' then
    if payment.razorpay_payment_id is distinct from p_gateway_id then raise exception 'Payment does not match order'; end if;
    return payment.alert_id;
  end if;
  new_alert := public.fulfil_tracker_payment(payment);
  update public.payments set status = 'success', alert_id = new_alert,
    razorpay_payment_id = p_gateway_id, updated_at = now() where id = payment.id;
  update public.coupons set used_count = used_count + 1 where id = payment.coupon_id;
  return new_alert;
end;
$$;

create function public.redeem_free_tracker_payment(p_user uuid, p_id bigint)
returns bigint language plpgsql set search_path = '' as $$
declare
  payment public.payments;
  new_alert bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  select * into strict payment from public.payments where id = p_id and user_id = p_user and amount_paise = 0 for update;
  if payment.status = 'success' then return payment.alert_id; end if;
  if exists(select 1 from public.payments where user_id = p_user and coupon_id = payment.coupon_id
      and status = 'success' and amount_paise = 0) then
    raise exception 'This free coupon has already been used on your account';
  end if;
  perform 1 from public.coupons where id = payment.coupon_id and is_active and valid_from <= now()
    and (valid_until is null or valid_until > now()) for update;
  if not found then raise exception 'This coupon is unavailable'; end if;
  new_alert := public.fulfil_tracker_payment(payment);
  update public.payments set status = 'success', alert_id = new_alert, updated_at = now() where id = p_id;
  update public.coupons set used_count = used_count + 1 where id = payment.coupon_id;
  return new_alert;
end;
$$;
revoke execute on function public.tracker_plan_quote(uuid,text), public.attach_package_alert(uuid,jsonb,bigint),
  public.fulfil_tracker_payment(public.payments), public.redeem_free_tracker_payment(uuid,bigint) from public, anon, authenticated;
grant execute on function public.tracker_plan_quote(uuid,text), public.attach_package_alert(uuid,jsonb,bigint),
  public.fulfil_tracker_payment(public.payments), public.redeem_free_tracker_payment(uuid,bigint) to service_role;

create or replace function public.admin_paid_customers(p_after uuid, p_limit integer)
returns table (user_id uuid, name text, email text, payment_count bigint, gross_paise bigint, last_payment_at timestamptz)
language sql stable set search_path = '' as $$
  select p.id, p.name, p.email, count(pay.id), sum(pay.amount_paise), max(pay.updated_at)
  from public.profiles p
  join public.payments pay on pay.user_id = p.id
  where public.is_superadmin() and pay.status = 'success' and pay.payu_mode = 'live' and pay.amount_paise > 0
    and (p_after is null or p.id > p_after)
  group by p.id, p.name, p.email
  order by p.id
  limit coalesce(least(greatest(p_limit, 1), 500), 50);
$$;
commit;
