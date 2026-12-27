begin;

-- Only these restricted functions need access to the auth email addresses.
alter function public.campaign_audience(text, integer) owner to postgres;
alter function public.campaign_audience(text, integer) security definer;
alter function public.claim_email_campaign_batch(uuid) owner to postgres;
alter function public.claim_email_campaign_batch(uuid) security definer;

revoke execute on function public.campaign_audience(text, integer),
  public.claim_email_campaign_batch(uuid) from public, anon, authenticated;
grant execute on function public.campaign_audience(text, integer),
  public.claim_email_campaign_batch(uuid) to service_role;

commit;
