import { useEffect, useState } from 'react';
import { settings, supabase } from './api';

const format = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function usePublicPricing() {
  const [pricing, setPricing] = useState({ doomsday: '₹50', plan: '₹99' });
  useEffect(() => {
    let active = true;
    Promise.all([
      settings.get(),
      supabase.from('movie_pricing').select('price_paise')
        .eq('movie_key', 'avengersdoomsday').eq('is_active', true).maybeSingle(),
    ]).then(([config, movie]) => {
      if (!active) return;
      setPricing({
        doomsday: movie.error ? null : movie.data && format(movie.data.price_paise),
        plan: format(config.data?.plan_price_paise ?? 9900),
      });
    });
    return () => { active = false; };
  }, []);
  return pricing;
}
