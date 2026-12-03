import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { settings, supabase } from '../api';

export default function AdminSubscription() {
  const [plan, setPlan] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    settings.get().then(({ data, error }) => {
      if (!current) return;
      if (error) setLoadError(true);
      else setPlan({
        price: (data.plan_price_paise ?? 9900) / 100,
        trackers: data.plan_trackers ?? 3,
        days: data.plan_days ?? 30,
        visible: data.plan_visible !== false,
      });
    });
    return () => { current = false; };
  }, []);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    const values = {
      plan_price_paise: Math.round(Number(plan.price) * 100),
      plan_trackers: Number(plan.trackers),
      plan_days: Number(plan.days),
      plan_visible: plan.visible,
    };
    try {
      const updated_at = new Date().toISOString();
      const { error } = await supabase.from('settings').upsert(
        Object.entries(values).map(([key, value]) => ({ key, value, updated_at })),
        { onConflict: 'key' },
      );
      if (error) throw error;
      toast.success('Subscription offer updated');
    } catch {
      toast.error('Could not save the subscription offer.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="admin-card space-y-4 p-4">
      <div>
        <h3 className="font-bold">Subscription offer</h3>
        <p className="mt-1 text-xs text-white/60">Updates apply to future purchases. Renewals are manual.</p>
      </div>
      {loadError && <p role="alert">Could not load subscription settings.</p>}
      {!plan && !loadError && <p role="status">Loading subscription settings...</p>}
      {plan && <form onSubmit={save} className="grid gap-3 sm:grid-cols-3">
        {[
          ['price', 'Price in INR', 100000, '0.01'],
          ['trackers', 'Trackers per plan', 100, '1'],
          ['days', 'Access period in days', 365, '1'],
        ].map(([key, label, max, step]) => (
          <label key={key} className="block text-sm">{label}
            <input className="glass-input mt-1" type="number" required min="1" max={max} step={step}
              value={plan[key]} onChange={(event) => setPlan({ ...plan, [key]: event.target.value })} />
          </label>
        ))}
        <div className="sm:col-span-3">
          <label className="mb-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={plan.visible}
              onChange={(event) => setPlan({ ...plan, visible: event.target.checked })} />
            Show the subscription offer and accept new purchases
          </label>
          <button type="submit" className="btn-primary" disabled={saving}><Save size={15} /> Save subscription</button>
        </div>
      </form>}
    </section>
  );
}
