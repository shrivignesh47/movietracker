import { useEffect, useState } from 'react';
import { supabase } from '../api';

export default function CampaignPreferences({ account }) {
  const [subscribed, setSubscribed] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    supabase.from('email_campaign_preferences').select('subscribed').eq('user_id', account.id).maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        if (error) setError('Email preferences could not be loaded.');
        else setSubscribed(data?.subscribed ?? (account.user_metadata?.offers_by_email === true));
      });
    return () => { current = false; };
  }, [account]);
  async function change(checked) {
    setPending(true);
    setError('');
    try {
      const response = await supabase.from('email_campaign_preferences').upsert({ user_id: account.id, subscribed: checked });
      if (response.error) throw response.error;
      setSubscribed(checked);
    } catch {
      setError('Could not save email preferences.');
    } finally {
      setPending(false);
    }
  }
  return <section id="email-preferences" className="glass-panel mt-6 space-y-3 p-5">
    <h2 className="font-bold">Offer and announcement emails</h2>
    <label className="flex items-center gap-2 text-sm text-white/75">
      <input type="checkbox" disabled={pending || subscribed === null} checked={subscribed === true}
        onChange={(event) => change(event.target.checked)} />
      Send me MovieTracker offers and announcements
    </label>
    {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
  </section>;
}
