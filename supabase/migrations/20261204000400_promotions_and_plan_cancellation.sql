begin;

create table if not exists public.site_promotions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ticker', 'card')),
  title text not null default '' check (char_length(title) <= 100),
  message text not null check (char_length(btrim(message)) between 1 and 500),
  button_label text not null default '' check (char_length(button_label) <= 50),
  button_url text not null default '' check (
    button_url in ('', '/') or (char_length(button_url) <= 600 and button_url ~ '^(/[^/\\]|https://[^/[:space:]]+)')
  ),
  is_visible boolean not null default false,
  sort_order integer not null default 0 check (sort_order between 0 and 10000)
);

create unique index if not exists site_promotions_single_ticker on public.site_promotions(kind) where kind = 'ticker';
alter table public.site_promotions enable row level security;
revoke all on public.site_promotions from public, anon, authenticated;
grant select on public.site_promotions to anon, authenticated;
grant insert, update, delete on public.site_promotions to authenticated;
drop policy if exists "Read visible site promotions" on public.site_promotions;
create policy "Read visible site promotions" on public.site_promotions for select using (is_visible);
drop policy if exists "Superadmins manage site promotions" on public.site_promotions;
create policy "Superadmins manage site promotions" on public.site_promotions for all to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());

alter table public.plans add column if not exists cancelled_at timestamptz;
grant select (cancelled_at) on public.plans to authenticated;

alter table public.alerts add column if not exists subscription_plan_id bigint references public.plans(id) on delete set null;
create index if not exists alerts_subscription_plan_idx on public.alerts(subscription_plan_id);

update public.alerts a set subscription_plan_id = pl.id
from public.plans pl
join public.payments payment on payment.id = pl.payment_id
where a.id = payment.alert_id and a.user_id = pl.user_id and a.subscription_plan_id is null;

-- Legacy additional trackers can be linked when the buyer and expiry identify one plan.
with linked as (
  select a.id as alert_id, min(pl.id) as plan_id
  from public.alerts a join public.plans pl
    on a.user_id = pl.user_id and a.tracking_expires_at = pl.expires_at
  where a.subscription_plan_id is null
  group by a.id having count(*) = 1
)
update public.alerts a set subscription_plan_id = linked.plan_id
from linked where a.id = linked.alert_id;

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

create or replace function public.settle_payment(p_txnid text, p_gateway_id text, p_amount integer, p_mode text)
returns bigint language plpgsql set search_path = '' as $$
declare
  payment public.payments;
  new_alert_id bigint;
  expiry timestamptz;
  has_alert boolean;
  subscription_id bigint;
begin
  select * into payment from public.payments where txnid = p_txnid for update;
  if not found or payment.amount_paise is distinct from p_amount
      or payment.payu_mode is distinct from p_mode then
    raise exception 'Payment does not match order';
  end if;
  if payment.status = 'success' then return payment.alert_id; end if;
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
    payu_payment_id = p_gateway_id, updated_at = now() where id = payment.id;
  update public.coupons set used_count = used_count + 1 where id = payment.coupon_id;
  return new_alert_id;
end;
$$;

-- The plan remains in account history with its cancellation time. Use the
-- effective end of access to stop the existing scanner and checkout paths.
create or replace function public.cancel_tracker_plan(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.plans;
  stopped_at timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  select * into target from public.plans where id = p_id for update;
  if not found or (target.user_id <> auth.uid() and not public.is_superadmin()) then
    raise exception 'Subscription not available' using errcode = '42501';
  end if;
  if target.cancelled_at is not null then return true; end if;
  if target.expires_at <= stopped_at then return false; end if;

  update public.plans set cancelled_at = stopped_at, expires_at = stopped_at where id = target.id;
  update public.alerts a set is_active = false, tracking_expires_at = stopped_at
    where a.subscription_plan_id = target.id and a.user_id = target.user_id;
  return true;
end;
$$;

revoke execute on function public.cancel_tracker_plan(bigint) from public, anon;
grant execute on function public.cancel_tracker_plan(bigint) to authenticated;

insert into public.settings(key, value) values ('plan_visible', 'true') on conflict do nothing;

commit;
