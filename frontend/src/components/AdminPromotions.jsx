import { useEffect, useState } from 'react';
import { LayoutTemplate, Megaphone, Plus, Save } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { supabase } from '../api';
import { promotionUrl } from '../promotionUrl';

const empty = (kind) => ({
  kind, title: '', message: '', button_label: '', button_url: '', is_visible: false, sort_order: 0,
});

export default function AdminPromotions() {
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadingError, setLoadingError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await supabase.from('site_promotions').select('*').order('sort_order').order('id');
    if (error) throw error;
    setItems(data);
  }

  useEffect(() => {
    load().catch(() => setLoadingError(true));
  }, []);

  async function run(operation, success) {
    setBusy(true);
    try {
      const { error } = await operation;
      if (error) throw error;
      await load();
      toast.success(success);
      return true;
    } catch {
      toast.error('Could not save the promotion.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    const url = promotionUrl(draft.button_url);
    if (draft.button_url.trim() && !url) return toast.error('Use a site path or an HTTPS URL.');
    if (Boolean(draft.button_label.trim()) !== Boolean(url)) return toast.error('Enter both the button label and link.');
    const { id, ...fields } = draft;
    const values = {
      ...fields, title: fields.title.trim(), message: fields.message.trim(),
      button_label: fields.button_label.trim(), button_url: url ?? '', sort_order: Number(fields.sort_order),
    };
    if (await run(id
      ? supabase.from('site_promotions').update(values).eq('id', id).select('id').single()
      : supabase.from('site_promotions').insert(values).select('id').single(),
    'Promotion saved')) setDraft(null);
  }

  const ticker = items?.find((item) => item.kind === 'ticker');
  const cards = items?.filter((item) => item.kind === 'card') ?? [];
  const change = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  if (loadingError) return <p role="alert">Could not load promotions. Check the Supabase migration.</p>;
  if (!items) return <p role="status">Loading promotions...</p>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="admin-card p-4">
          <h3 className="flex items-center gap-2 font-bold"><Megaphone size={17} /> Header announcement</h3>
          <p className="mt-1 text-sm text-white/60">Scrolling text at the top of the site.</p>
          <button type="button" className="btn-outline mt-3" disabled={busy} onClick={() => setDraft(ticker || empty('ticker'))}>
            {ticker ? 'Edit announcement' : 'Add announcement'}
          </button>
        </section>
        <section className="admin-card p-4">
          <h3 className="flex items-center gap-2 font-bold"><LayoutTemplate size={17} /> Homepage promotions</h3>
          <p className="mt-1 text-sm text-white/60">{cards.filter((card) => card.is_visible).length} of {cards.length} cards published</p>
          <button type="button" className="btn-primary mt-3" disabled={busy} onClick={() => setDraft(empty('card'))}>
            <Plus size={15} /> Add promotional card
          </button>
        </section>
      </div>

      {draft && <form className="admin-card space-y-3 p-4" onSubmit={save}>
        <h3 className="font-bold">{draft.kind === 'ticker' ? 'Header announcement' : 'Homepage promotional card'}</h3>
        {draft.kind === 'card' && <label className="block text-sm">Title
          <input className="glass-input mt-1" value={draft.title} maxLength={100} required onChange={(event) => change('title', event.target.value)} />
        </label>}
        <label className="block text-sm">Message
          <textarea className="glass-input mt-1" rows={3} value={draft.message} maxLength={500} required onChange={(event) => change('message', event.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">Button label
            <input className="glass-input mt-1" value={draft.button_label} maxLength={50} onChange={(event) => change('button_label', event.target.value)} />
          </label>
          <label className="block text-sm">Button link
            <input className="glass-input mt-1" value={draft.button_url} maxLength={600} placeholder="/pricing"
              onChange={(event) => change('button_url', event.target.value)} />
          </label>
        </div>
        {draft.kind === 'card' && <label className="block text-sm">Display order
          <input className="glass-input mt-1 sm:max-w-32" type="number" min="0" max="10000" step="1"
            value={draft.sort_order} onChange={(event) => change('sort_order', event.target.value)} required />
        </label>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.is_visible} onChange={(event) => change('is_visible', event.target.checked)} />
          Show publicly
        </label>
        <div className="flex gap-2">
          <button type="submit" className="btn-primary" disabled={busy}>
            <Save size={15} /> {draft.kind === 'ticker' ? 'Save announcement' : 'Save promotional card'}
          </button>
          <button type="button" className="btn-outline" disabled={busy} onClick={() => setDraft(null)}>Cancel editing</button>
        </div>
      </form>}

      {!items.length && <p className="text-sm text-white/60">No announcements or promotional cards yet.</p>}
      <ul className="divide-y divide-white/10">
        {[...(ticker ? [ticker] : []), ...cards].map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{item.kind === 'ticker' ? 'Header announcement' : item.title}</p>
            <p className="mt-1 max-w-lg break-words text-xs text-white/65">{item.message}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={item.is_visible ? 'text-xs text-emerald-300' : 'text-xs text-white/55'}>{item.is_visible ? 'Published' : 'Hidden'}</span>
            <button type="button" className="btn-outline" disabled={busy} onClick={() => setDraft(item)}>Edit</button>
            <button type="button" className="btn-outline" disabled={busy} onClick={async () => {
              const visible = !item.is_visible;
              if (await run(supabase.from('site_promotions').update({ is_visible: visible }).eq('id', item.id).select('id').single(),
                visible ? 'Promotion published' : 'Promotion hidden')) {
                setDraft((current) => current?.id === item.id ? { ...current, is_visible: visible } : current);
              }
            }}>{item.is_visible ? 'Hide' : 'Show'}</button>
          </div>
        </li>)}
      </ul>
    </div>
  );
}
