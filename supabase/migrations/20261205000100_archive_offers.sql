begin;
alter table public.movie_pricing add column archived_at timestamptz,
  add constraint movie_price_archived_inactive check (archived_at is null or not is_active);
alter table public.coupons add column archived_at timestamptz,
  add constraint coupon_archived_inactive check (archived_at is null or not is_active);

create function public.archive_offer(p_kind text, p_key text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_superadmin(), false) then
    raise exception 'Superadmin access required' using errcode = '42501';
  end if;
  if p_kind = 'movie' then
    update public.movie_pricing set is_active = false, archived_at = clock_timestamp()
    where movie_key = p_key and archived_at is null;
  elsif p_kind = 'coupon' then
    update public.coupons set is_active = false, archived_at = clock_timestamp()
    where id = p_key::bigint and archived_at is null;
  else
    raise exception 'Invalid offer type';
  end if;
  if not found then raise exception 'Offer no longer exists'; end if;
end;
$$;
revoke all on function public.archive_offer(text,text) from public, anon;
grant execute on function public.archive_offer(text,text) to authenticated;
commit;
