begin;

grant select (id, user_id, payment_id, trackers_total, trackers_used, expires_at)
  on public.plans to authenticated;
grant select (id, user_id, txnid, amount_paise, product_type, status, payu_mode, updated_at)
  on public.payments to authenticated;

create policy "Superadmins can view plans" on public.plans
  for select to authenticated using (public.is_superadmin());
create policy "Superadmins can view payments" on public.payments
  for select to authenticated using (public.is_superadmin());

commit;
