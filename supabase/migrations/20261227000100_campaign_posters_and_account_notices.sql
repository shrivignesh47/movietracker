begin;

alter table public.email_campaigns add column if not exists poster_url text;

create or replace function public.campaign_audience(p_segment text, p_days integer)
returns table(user_id uuid) language sql stable set search_path = '' as $$
  select u.id from auth.users u
  left join public.email_campaign_preferences f on f.user_id = u.id
  where u.email_confirmed_at is not null and u.email is not null
    and (p_segment = 'account_notice'
      or coalesce(f.subscribed, (u.raw_user_meta_data->'offers_by_email') = 'true'::jsonb, false))
    and case p_segment
      when 'account_notice' then true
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
      when 'paid' then exists (
        select 1 from public.payments p where p.user_id = u.id and p.amount_paise > 0
          and p.status = 'success' and p.updated_at >= now() - make_interval(days => p_days)
      )
      else false
    end;
$$;

create or replace function public.queue_email_campaign(
  p_subject text, p_message text, p_segment text, p_days integer, p_poster_url text
)
returns uuid language plpgsql set search_path = '' as $$
declare campaign uuid;
begin
  campaign := public.queue_email_campaign(p_subject, p_message, p_segment, p_days);
  update public.email_campaigns set poster_url = p_poster_url where id = campaign;
  return campaign;
end;
$$;

revoke execute on function public.queue_email_campaign(text,text,text,integer,text) from public, anon, authenticated;
grant execute on function public.queue_email_campaign(text,text,text,integer,text) to service_role;

create or replace function public.claim_email_campaign_batch(p_campaign uuid)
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
    from picked where d.id = picked.id returning d.id, d.user_id, d.campaign_id
  )
  select c.id, case when u.email_confirmed_at is not null
    and (campaign.segment = 'account_notice'
      or coalesce(f.subscribed, (u.raw_user_meta_data->'offers_by_email') = 'true'::jsonb, false))
    then u.email::text end
  from claimed c
  join public.email_campaigns campaign on campaign.id = c.campaign_id
  join auth.users u on u.id = c.user_id
  left join public.email_campaign_preferences f on f.user_id = c.user_id;
end;
$$;

commit;
