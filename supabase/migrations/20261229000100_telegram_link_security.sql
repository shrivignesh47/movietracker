-- A Telegram chat may only be linked after its owner sends the bot a code that
-- the server issued. Browsers can read or remove a link, never create one.
begin;

drop policy if exists "Users can insert own telegram link" on public.telegram_links;
drop policy if exists "Users can update own telegram link" on public.telegram_links;
revoke insert, update on public.telegram_links from public, anon, authenticated;

drop policy if exists "Users can insert own otps" on public.telegram_otps;
drop policy if exists "Users can update own otps" on public.telegram_otps;
revoke insert, update, delete on public.telegram_otps from public, anon, authenticated;

-- Codes issued before this migration may have been written by a browser.
update public.telegram_otps set is_used = true where is_used is distinct from true;

-- profiles and alerts also carry the chat id. The website may clear it
-- (disconnect) but only the server may set it.
create or replace function public.guard_telegram_chat()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.telegram_chat_id is not null
     and (tg_op = 'INSERT' or new.telegram_chat_id is distinct from old.telegram_chat_id) then
    raise exception 'Connect Telegram through the bot' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_telegram_chat on public.profiles;
create trigger guard_telegram_chat before insert or update on public.profiles
  for each row execute function public.guard_telegram_chat();
drop trigger if exists guard_telegram_chat on public.alerts;
create trigger guard_telegram_chat before insert or update on public.alerts
  for each row execute function public.guard_telegram_chat();

commit;
