-- Production never received the access rules from 20261203000100_paid_alerts.
-- Restores them, and closes the cache and scanner tables to browsers.
begin;

-- Accounts: read your own profile only, and never change your own role.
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

-- Alerts are created by the server. Owners may pause them or clear the chat.
revoke insert, update on public.alerts from public, anon, authenticated;
grant update (is_active, telegram_chat_id) on public.alerts to authenticated;
drop policy if exists "Users can insert own alerts" on public.alerts;

-- Only Edge Functions use these tables.
alter table public.cities enable row level security;
alter table public.movies enable row level security;
alter table public.theaters enable row level security;
alter table public.movie_theaters enable row level security;
alter table public.scanner_state enable row level security;
revoke all on public.cities, public.movies, public.theaters, public.movie_theaters,
  public.scanner_state from public, anon, authenticated;

commit;
