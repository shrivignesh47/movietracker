begin;

drop policy if exists "Users can view own plans" on public.plans;
create policy "Users can view own plans" on public.plans
  for select to authenticated using (user_id = auth.uid());
grant select (id, user_id, trackers_total, trackers_used, expires_at) on public.plans to authenticated;

alter table public.settings add constraint plan_settings_value_check check (
  case key
    when 'plan_price_paise' then jsonb_typeof(value) = 'number' and value::text ~ '^[0-9]{3,8}$'
      and value between '100'::jsonb and '10000000'::jsonb
    when 'plan_trackers' then jsonb_typeof(value) = 'number' and value::text ~ '^[0-9]{1,3}$'
      and value between '1'::jsonb and '100'::jsonb
    when 'plan_days' then jsonb_typeof(value) = 'number' and value::text ~ '^[0-9]{1,3}$'
      and value between '1'::jsonb and '365'::jsonb
    else true
  end
) not valid;

create or replace function public.settle_payment(p_txnid text, p_gateway_id text, p_amount integer, p_mode text)
returns bigint language plpgsql set search_path = '' as $$
declare
  payment public.payments;
  new_alert_id bigint;
  expiry timestamptz;
  has_alert boolean;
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
      values (payment.user_id, payment.id, payment.plan_trackers, case when has_alert then 1 else 0 end, expiry);
  end if;
  if has_alert or payment.product_type = 'alert' then
    new_alert_id := public.insert_paid_alert(payment.user_id, payment.alert_payload, expiry);
  end if;
  update public.payments set status = 'success', alert_id = new_alert_id,
    payu_payment_id = p_gateway_id, updated_at = now() where id = payment.id;
  update public.coupons set used_count = used_count + 1 where id = payment.coupon_id;
  return new_alert_id;
end;
$$;

commit;
