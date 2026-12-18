begin;

alter table public.plans add column if not exists cancelled_at timestamptz;
grant select (cancelled_at, trackers_per_movie, booster_movie_key, offer_name)
  on public.plans to authenticated;

create or replace function public.cancel_tracker_plan(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target public.plans;
  stopped_at timestamptz := now();
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select * into target from public.plans where id = p_id for update;
  if not found or (target.user_id <> actor and not public.is_superadmin()) then
    raise exception 'Subscription not available' using errcode = '42501';
  end if;
  if target.cancelled_at is not null then return true; end if;
  if target.expires_at <= stopped_at then return false; end if;

  update public.plans set cancelled_at = stopped_at, expires_at = stopped_at where id = target.id;
  update public.alerts set is_active = false, tracking_expires_at = stopped_at
    where subscription_plan_id = target.id and user_id = target.user_id;
  return true;
end;
$$;

revoke execute on function public.cancel_tracker_plan(bigint) from public, anon;
grant execute on function public.cancel_tracker_plan(bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
