alter table public.alerts add column if not exists telegram_delivery text
  check (telegram_delivery in ('sent', 'failed', 'not_linked', 'not_configured'));
