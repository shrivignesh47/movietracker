import { useEffect, useState } from 'react';
import { supabase } from '../api';

export default function useSitePromotions(kind) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let current = true;
    const refresh = () => {
      supabase.from('site_promotions').select('id,title,message,button_label,button_url')
        .eq('kind', kind).eq('is_visible', true).order('sort_order').order('id')
        .then(({ data, error }) => { if (current && !error) setRows(data); });
    };
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => { current = false; clearInterval(timer); };
  }, [kind]);
  return rows;
}
