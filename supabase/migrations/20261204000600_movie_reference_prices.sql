begin;
alter table public.movie_pricing add column if not exists reference_price_paise integer;
alter table public.movie_pricing add constraint movie_price_reference_check
  check (reference_price_paise is null or reference_price_paise > price_paise);
update public.movie_pricing
set price_paise = 2500, reference_price_paise = 5000
where movie_key = 'avengersdoomsday' and price_paise = 5000 and reference_price_paise is null;
commit;
