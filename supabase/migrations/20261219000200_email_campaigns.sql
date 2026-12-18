begin;
create table public.email_campaign_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  subscribed boolean not null
);
alter table public.email_campaign_preferences enable row level security;
grant select, insert, update on public.email_campaign_preferences to authenticated;
create policy "Own email preferences" on public.email_campaign_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  subject text not null,
  message text not null,
  segment text not null,
  audience_size integer not null default 0
);
create table public.email_campaign_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.email_campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  outcome text not null default 'queued' check (outcome in ('queued', 'sending', 'accepted', 'failed', 'uncertain', 'skipped')),
  started_at timestamptz,
  unique(campaign_id, user_id)
);
alter table public.email_campaigns enable row level security;
alter table public.email_campaign_deliveries enable row level security;
grant all on public.email_campaigns, public.email_campaign_deliveries, public.email_campaign_preferences to service_role;
create index email_campaign_queue_idx on public.email_campaign_deliveries(campaign_id, outcome);

create function public.campaign_audience(p_segment text, p_days integer)
returns table(user_id uuid) language sql stable set search_path = '' as $$
  select u.id from auth.users u
  left join public.email_campaign_preferences f on f.user_id = u.id
  where u.email_confirmed_at is not null and u.email is not null
    and coalesce(f.subscribed, (u.raw_user_meta_data->'offers_by_email') = 'true'::jsonb, false)
    and case p_segment
      when 'all' then true
      when 'inactive' then u.created_at >= now() - make_interval(days => p_days)
        and u.created_at < now() - interval '1 day'
        and not exists (select 1 from public.alerts a where a.user_id = u.id)
        and not exists (select 1 from public.payments p where p.user_id = u.id and p.status = 'success')
      when 'checkout' then exists (
        select 1 from public.payments p where p.user_id = u.id and p.amount_paise > 0
          and p.status in ('created', 'pending', 'failure', 'expired')
          and p.updated_at between now() - make_interval(days => p_days) and now() - interval '1 hour'
          and not exists (select 1 from public.payments paid where paid.user_id = u.id
            and paid.status = 'success' and paid.updated_at >= p.updated_at)
      )
      when 'paid' then exists (select 1 from public.payments p where p.user_id = u.id and p.amount_paise > 0
        and p.status = 'success' and p.updated_at >= now() - make_interval(days => p_days))
      else false
    end;
$$;

create function public.queue_email_campaign(p_subject text, p_message text, p_segment text, p_days integer)
returns uuid language plpgsql set search_path = '' as $$
declare campaign uuid; recipient_count integer;
begin
  insert into public.email_campaigns(subject, message, segment) values(p_subject, p_message, p_segment)
    returning id into campaign;
  insert into public.email_campaign_deliveries(campaign_id, user_id)
    select campaign, user_id from public.campaign_audience(p_segment, p_days);
  get diagnostics recipient_count = row_count;
  update public.email_campaigns set audience_size = recipient_count where id = campaign;
  return campaign;
end;
$$;

create function public.claim_email_campaign_batch(p_campaign uuid)
returns table(id uuid, recipient text) language plpgsql set search_path = '' as $$
begin
  update public.email_campaign_deliveries set outcome = 'uncertain'
    where campaign_id = p_campaign and outcome = 'sending' and started_at < now() - interval '5 minutes';
  return query
  with picked as (
    select d.id from public.email_campaign_deliveries d
    where d.campaign_id = p_campaign and d.outcome = 'queued' order by d.id limit 5 for update skip locked
  ), claimed as (
    update public.email_campaign_deliveries d set outcome = 'sending', started_at = now()
    from picked where d.id = picked.id returning d.id, d.user_id
  )
  select c.id, case when u.email_confirmed_at is not null
    and coalesce(f.subscribed, (u.raw_user_meta_data->'offers_by_email') = 'true'::jsonb, false)
    then u.email::text end
  from claimed c join auth.users u on u.id = c.user_id
  left join public.email_campaign_preferences f on f.user_id = c.user_id;
end;
$$;
create function public.email_campaign_counts(p_campaign uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(outcome, total), '{}'::jsonb) from (
    select outcome, count(*) as total from public.email_campaign_deliveries
    where campaign_id = p_campaign group by outcome
  ) totals;
$$;
revoke execute on function public.campaign_audience(text,integer), public.queue_email_campaign(text,text,text,integer),
  public.claim_email_campaign_batch(uuid), public.email_campaign_counts(uuid) from public, anon, authenticated;
grant execute on function public.campaign_audience(text,integer), public.queue_email_campaign(text,text,text,integer),
  public.claim_email_campaign_batch(uuid), public.email_campaign_counts(uuid) to service_role;
commit;
