begin;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('user', 'subadmin', 'superadmin'));

create table if not exists public.active_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null default now()
);
create index if not exists active_accounts_last_seen_idx on public.active_accounts(last_seen);
alter table public.active_accounts enable row level security;
revoke all on public.active_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.active_accounts to service_role;

create or replace function public.admin_operations(p_include_billing boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'active_browsers', (select count(*) from public.site_visitors where last_seen > now() - interval '75 seconds'),
    'active_accounts', (select count(*) from public.active_accounts where last_seen > now() - interval '75 seconds'),
    'accounts', (select count(*) from public.profiles),
    'trackers', (
      select jsonb_build_object(
        'watching', count(*) filter (where is_active and status is distinct from 'triggered'
          and (tracking_expires_at is null or tracking_expires_at > now())),
        'pushed', count(*) filter (where telegram_delivery = 'sent'),
        'failed', count(*) filter (where telegram_delivery = 'failed' or status = 'error'),
        'paused', count(*) filter (where not is_active and status is distinct from 'triggered'
          and (tracking_expires_at is null or tracking_expires_at > now()))
      ) from public.alerts
    ),
    'signups', (
      select jsonb_agg(jsonb_build_object('day', day, 'count', daily.total) order by day)
      from (
        select timezone('Asia/Kolkata', now())::date - offset_days as day
        from generate_series(0, 6) as days(offset_days)
      ) calendar
      cross join lateral (
        select count(*) as total from public.profiles
        where created_at >= calendar.day::timestamp at time zone 'Asia/Kolkata'
          and created_at < (calendar.day + 1)::timestamp at time zone 'Asia/Kolkata'
      ) daily
    ),
    'billing', case when p_include_billing then (
      select jsonb_build_object('customers', count(distinct user_id), 'payments', count(*),
        'gross_paise', coalesce(sum(amount_paise), 0),
        'active_plans', (
          select count(*) from public.plans pl
          join public.payments pp on pp.id = pl.payment_id
          where pl.expires_at > now() and pp.status = 'success' and pp.payu_mode = 'live'
        ))
      from public.payments where status = 'success' and payu_mode = 'live'
    ) end
  );
$$;
revoke execute on function public.admin_operations(boolean) from public, anon, authenticated;
grant execute on function public.admin_operations(boolean) to service_role;

create or replace function public.admin_paid_customers(p_after uuid, p_limit integer)
returns table (
  user_id uuid, name text, email text, payment_count bigint,
  gross_paise bigint, last_payment_at timestamptz
)
language sql stable set search_path = '' as $$
  select p.id, p.name, p.email, count(pay.id), sum(pay.amount_paise), max(pay.updated_at)
  from public.profiles p
  join public.payments pay on pay.user_id = p.id
  where public.is_superadmin() and pay.status = 'success' and pay.payu_mode = 'live'
    and (p_after is null or p.id > p_after)
  group by p.id, p.name, p.email
  order by p.id
  limit coalesce(least(greatest(p_limit, 1), 500), 50);
$$;
revoke execute on function public.admin_paid_customers(uuid, integer) from public, anon;
grant execute on function public.admin_paid_customers(uuid, integer) to authenticated;

commit;
