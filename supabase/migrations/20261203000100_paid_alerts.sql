begin;

drop policy if exists "Profiles are viewable by everyone" on public.profiles;
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile" on public.profiles
  for select to authenticated using (id = auth.uid());

create or replace function public.guard_profile_role()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.role is distinct from old.role and not public.is_superadmin() then
    raise exception 'Superadmin access required' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_profile_role on public.profiles;
create trigger guard_profile_role before update on public.profiles
  for each row execute function public.guard_profile_role();

alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles add constraint profiles_id_fkey
  foreign key (id) references auth.users(id) on delete cascade;

create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.movie_pricing (
  movie_key text primary key check (movie_key ~ '^[a-z0-9]+$'),
  movie_title text not null,
  price_paise integer not null check (price_paise between 100 and 10000000),
  is_active boolean not null default true
);
create table if not exists public.coupons (
  id bigint generated always as identity primary key,
  code text not null unique check (code ~ '^[A-Z0-9-]{3,32}$'),
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  value integer not null check (value > 0 and (discount_type <> 'percent' or value < 100)),
  movie_key text references public.movie_pricing(movie_key),
  is_active boolean not null default true,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  used_count integer not null default 0
);
create table if not exists public.payments (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  txnid text not null unique,
  amount_paise integer not null check (amount_paise >= 100),
  discount_paise integer not null,
  product_type text not null check (product_type in ('alert', 'plan')),
  movie_key text,
  coupon_id bigint references public.coupons(id),
  alert_payload jsonb not null,
  plan_trackers integer,
  plan_days integer,
  status text not null default 'created' check (status in ('created', 'pending', 'success', 'failure', 'expired')),
  payu_mode text not null check (payu_mode in ('live', 'test')),
  payu_payment_id text,
  alert_id bigint references public.alerts(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.plans (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  payment_id bigint not null unique references public.payments(id) on delete cascade,
  trackers_total integer not null check (trackers_total > 0),
  trackers_used integer not null default 0 check (trackers_used between 0 and trackers_total),
  expires_at timestamptz not null
);
create index if not exists plans_available_idx on public.plans(user_id, expires_at);
create table if not exists public.site_visitors (
  session_id text primary key,
  last_seen timestamptz not null
);
create index if not exists site_visitors_seen_idx on public.site_visitors(last_seen);

alter table public.alerts add column if not exists tracking_expires_at timestamptz;
revoke insert, update on public.alerts from anon, authenticated, public;
grant update (is_active, telegram_chat_id) on public.alerts to authenticated;
drop policy if exists "Users can insert own alerts" on public.alerts;

alter table public.settings enable row level security;
alter table public.movie_pricing enable row level security;
alter table public.coupons enable row level security;
alter table public.payments enable row level security;
alter table public.plans enable row level security;
alter table public.site_visitors enable row level security;
revoke all on public.settings, public.movie_pricing, public.coupons, public.payments,
  public.plans, public.site_visitors from anon, authenticated, public;
grant select on public.settings, public.movie_pricing to anon, authenticated;
grant insert, update on public.settings, public.movie_pricing to authenticated;
grant select, insert on public.coupons to authenticated;
grant update (is_active) on public.coupons to authenticated;
grant all on public.settings, public.movie_pricing, public.coupons, public.payments,
  public.plans, public.site_visitors to service_role;
grant usage, select on sequence public.coupons_id_seq to authenticated;
grant usage, select on sequence public.coupons_id_seq, public.payments_id_seq,
  public.plans_id_seq to service_role;

drop policy if exists "Read settings" on public.settings;
create policy "Read settings" on public.settings for select using (true);
drop policy if exists "Manage settings" on public.settings;
create policy "Manage settings" on public.settings for all to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());
drop policy if exists "Read movie prices" on public.movie_pricing;
create policy "Read movie prices" on public.movie_pricing for select
  using (is_active or public.is_superadmin());
drop policy if exists "Manage movie prices" on public.movie_pricing;
create policy "Manage movie prices" on public.movie_pricing for all to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());
drop policy if exists "Manage coupons" on public.coupons;
create policy "Manage coupons" on public.coupons for all to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());

insert into public.settings(key, value) values
  ('plan_price_paise', '9900'), ('plan_trackers', '3'), ('plan_days', '30')
on conflict do nothing;
insert into public.movie_pricing(movie_key, movie_title, price_paise)
  values ('avengersdoomsday', 'Avengers: Doomsday', 5000)
on conflict do nothing;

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
declare chosen public.plans;
begin
  select * into chosen from public.plans
  where user_id = p_user and expires_at > now() and trackers_used < trackers_total
  order by expires_at, id limit 1 for update;
  if not found then return null; end if;
  update public.plans set trackers_used = trackers_used + 1 where id = chosen.id;
  return public.insert_paid_alert(p_user, p_alert, chosen.expires_at);
end;
$$;

create or replace function public.settle_payment(p_txnid text, p_gateway_id text, p_amount integer, p_mode text)
returns bigint language plpgsql set search_path = '' as $$
declare
  payment public.payments;
  new_alert_id bigint;
  expiry timestamptz;
begin
  select * into payment from public.payments where txnid = p_txnid for update;
  if not found or payment.amount_paise is distinct from p_amount
      or payment.payu_mode is distinct from p_mode then
    raise exception 'Payment does not match order';
  end if;
  if payment.status = 'success' then return payment.alert_id; end if;
  if payment.product_type = 'plan' then
    expiry := now() + make_interval(days => payment.plan_days);
    insert into public.plans(user_id, payment_id, trackers_total, trackers_used, expires_at)
      values (payment.user_id, payment.id, payment.plan_trackers, 1, expiry);
  end if;
  new_alert_id := public.insert_paid_alert(payment.user_id, payment.alert_payload, expiry);
  update public.payments set status = 'success', alert_id = new_alert_id,
    payu_payment_id = p_gateway_id, updated_at = now() where id = payment.id;
  update public.coupons set used_count = used_count + 1 where id = payment.coupon_id;
  return new_alert_id;
end;
$$;

revoke execute on function public.insert_paid_alert(uuid, jsonb, timestamptz),
  public.consume_plan_alert(uuid, jsonb),
  public.settle_payment(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.insert_paid_alert(uuid, jsonb, timestamptz),
  public.consume_plan_alert(uuid, jsonb),
  public.settle_payment(text, text, integer, text) to service_role;

commit;
