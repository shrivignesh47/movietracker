-- A Razorpay order is normally confirmed by the customer's browser. When the tab
-- closes first, check-alerts claims the order here and asks Razorpay directly.
begin;
alter table public.payments
  add column if not exists gateway_checked_at timestamptz,
  add column if not exists gateway_checks integer not null default 0;
create index if not exists payments_unsettled_razorpay_idx on public.payments (gateway_checked_at nulls first, id)
  where gateway = 'razorpay' and status in ('created', 'pending');

-- Waits 2, 4, 8 … minutes between checks (at most 6 hours) and stops after 7 days.
create or replace function public.claim_unsettled_razorpay(p_mode text, p_limit integer)
returns table (user_id uuid, razorpay_order_id text, amount_paise integer)
language sql set search_path = '' as $$
  update public.payments p set gateway_checked_at = now(), gateway_checks = p.gateway_checks + 1
  where p.id in (
    select c.id from public.payments c
    where c.gateway = 'razorpay' and c.status in ('created', 'pending') and c.payu_mode = p_mode
      and c.razorpay_order_id is not null
      and c.updated_at between now() - interval '7 days' and now() - interval '2 minutes'
      and (c.gateway_checked_at is null or c.gateway_checked_at
        < now() - least(interval '6 hours', interval '1 minute' * power(2, least(c.gateway_checks, 10))))
    order by c.gateway_checked_at nulls first, c.id
    limit least(greatest(p_limit, 1), 20)
    for update skip locked
  )
  returning p.user_id, p.razorpay_order_id, p.amount_paise;
$$;
revoke all on function public.claim_unsettled_razorpay(text, integer) from public, anon, authenticated;
grant execute on function public.claim_unsettled_razorpay(text, integer) to service_role;
commit;
