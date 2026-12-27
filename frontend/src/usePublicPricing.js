import { useEffect, useState } from 'react';
import { settings, supabase } from './api';
import { availablePackages, featuredMovies, formatPlanPrice } from './trackerOffers';

export default function usePublicPricing() {
  const [pricing, setPricing] = useState({ doomsday: null, doomsdayOriginal: null, packages: [], planVisible: false, loading: true });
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
        const packages = config.data ? availablePackages(config.data).filter((item) => item.active) : null;
        const featuredPlan = packages?.[0];
        setPricing((previous) => ({
          ...previous,
          loading: false, failed: Boolean(config.error),
          doomsday: movie.data ? formatPlanPrice(movie.data.price_paise) : null,
          doomsdayOriginal: movie.data?.reference_price_paise > movie.data?.price_paise
            ? formatPlanPrice(movie.data.reference_price_paise) : null,
          ...(packages && {
            plan: featuredPlan && formatPlanPrice(featuredPlan.price_paise),
            planTrackers: featuredPlan?.movies,
            planDays: featuredPlan?.days,
            planVisible: config.data.plan_visible !== false && config.data.tracker_free_access !== true && packages.length > 0,
            freeAccess: config.data.tracker_free_access === true,
            packages,
            featured: (config.data.featured_movies ?? featuredMovies).filter((item) => item.active),
            featureMode: config.data.featured_movie_mode ?? 'manual',
          }),
        }));
      }).catch(() => {
        if (active && request === revision) setPricing((previous) => ({ ...previous, loading: false, failed: true }));
      });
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
