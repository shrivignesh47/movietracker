import { useEffect, useState } from 'react';
import { settings, supabase } from './api';
import { availablePackages, featuredMovies } from './trackerOffers';

const format = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function usePublicPricing() {
  const [pricing, setPricing] = useState({ doomsday: null, doomsdayOriginal: null, plan: '₹99', planTrackers: 3, planDays: 30, planVisible: true });
  useEffect(() => {
    let active = true;
    let revision = 0;
    function refresh() {
      const request = ++revision;
      return Promise.all([
        settings.get(),
        supabase.from('movie_pricing').select('price_paise,reference_price_paise')
          .eq('movie_key', 'avengersdoomsday').eq('is_active', true).maybeSingle(),
      ]).then(([config, movie]) => {
        if (!active || request !== revision) return;
        setPricing({
          doomsday: movie.data ? format(movie.data.price_paise) : null,
          doomsdayOriginal: movie.data?.reference_price_paise > movie.data?.price_paise
            ? format(movie.data.reference_price_paise) : null,
          plan: format(availablePackages(config.data ?? {}).find((item) => item.active)?.price_paise ?? 9900),
          planTrackers: availablePackages(config.data ?? {}).find((item) => item.active)?.movies ?? 3,
          planDays: availablePackages(config.data ?? {}).find((item) => item.active)?.days ?? 30,
          planVisible: config.data?.plan_visible !== false && config.data?.tracker_free_access !== true &&
            availablePackages(config.data ?? {}).some((item) => item.active),
          freeAccess: config.data?.tracker_free_access === true,
          packages: availablePackages(config.data ?? {}).filter((item) => item.active),
          featured: (config.data?.featured_movies ?? featuredMovies).filter((item) => item.active),
        });
      }).catch(() => {});
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return pricing;
}
