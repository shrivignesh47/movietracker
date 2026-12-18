import { useEffect, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { emailCampaigns } from '../api';

const segments = {
  all: 'All opted-in customers',
  checkout: 'Started checkout without paying',
  inactive: 'Signed up without setting an alert',
  paid: 'Recent paying customers',
};
const outcomes = ['queued', 'sending', 'accepted', 'failed', 'uncertain', 'skipped'];

export default function AdminCampaigns() {
  const [draft, setDraft] = useState({ segment: 'all', days: 30, subject: '', message: '' });
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState(null);
  const [counts, setCounts] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function request(input) {
    const { data, error } = await emailCampaigns(input);
    if (error) throw new Error(error.error || error.message || 'Campaign request failed.');
    return data;
  }
  async function load() {
    const data = await request({ action: 'history' });
    setHistory(data.campaigns);
    setReady(data.smtp_ready);
  }
  useEffect(() => { load().catch((error) => setFeedback(error.message)); }, []);

  async function run(action) {
    setBusy(true);
    setFeedback('');
    try {
      if (action === 'preview') setPreview(await request({ action, ...draft }));
      else if (action === 'queue') {
        const { id } = await request({ action, ...draft });
        setSelected(id);
        await load();
        setCounts((await request({ action: 'status', id })).counts);
        setFeedback('Campaign queued. Review the audience before sending.');
      } else if (action === 'send') {
        let remaining = counts.queued;
        while (remaining > 0) {
          const { counts: next } = await request({ action, id: selected });
          setCounts(next);
          const queued = next.queued ?? 0;
          if (queued >= remaining) throw new Error('Sending paused. Refresh the campaign before continuing.');
          remaining = queued;
        }
        setFeedback('Queue processed. Review the delivery outcomes above.');
      } else {
        setCounts((await request({ action, id: selected })).counts);
      }
    } catch (error) {
      setFeedback(error.message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (patch) => { setPreview(null); setDraft({ ...draft, ...patch }); };
  return <div className="grid gap-5 xl:grid-cols-2">
    <form className="admin-card space-y-4 p-5" onSubmit={(event) => { event.preventDefault(); run('queue'); }}>
      <h3 className="flex items-center gap-2 font-bold"><Mail size={18} /> Compose campaign</h3>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <label className="text-sm">Audience
          <select className="glass-input mt-1" value={draft.segment} onChange={(event) => edit({ segment: event.target.value })}>
            {Object.entries(segments).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="text-sm">Lookback days
          <input type="number" className="glass-input mt-1" min="1" max="90" required value={draft.days}
            onChange={(event) => edit({ days: Number(event.target.value) })} />
        </label>
      </div>
      <label className="block text-sm">Subject
        <input className="glass-input mt-1" required maxLength={120} value={draft.subject} onChange={(event) => edit({ subject: event.target.value })} />
      </label>
      <label className="block text-sm">Message
        <textarea rows={6} className="glass-input mt-1" required maxLength={3600} value={draft.message} onChange={(event) => edit({ message: event.target.value })} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !draft.days} className="btn-outline" onClick={() => run('preview')}>Preview audience</button>
        <button type="submit" disabled={busy || !preview?.count} className="btn-primary">Queue campaign</button>
        {preview && <p className="text-sm text-white/70">{preview.count} recipients</p>}
      </div>
    </form>
    <section className="admin-card space-y-4 p-5">
      <h3 className="font-bold">Campaign activity</h3>
      {!ready && <p className="text-sm text-amber-300">Email relay is unavailable.</p>}
      <label className="block text-sm">Campaign
        <select className="glass-input mt-1" value={selected} disabled={busy} onChange={(event) => {
          setSelected(event.target.value);
          setCounts(null);
        }}>
          <option value="">Select a campaign</option>
          {history.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.subject} · {campaign.audience_size}</option>)}
        </select>
      </label>
      {counts && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {outcomes.map((outcome) => <div key={outcome} className="rounded-lg border border-white/10 bg-white/5 p-2">
          <dt className="text-xs capitalize text-white/60">{outcome}</dt><dd className="font-bold">{counts[outcome] ?? 0}</dd>
        </div>)}
      </dl>}
      {selected && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="btn-outline" onClick={() => run('status')}>Refresh status</button>
        <button type="button" disabled={busy || !ready || !counts?.queued} className="btn-primary" onClick={() => {
          if (window.confirm(`Send this campaign to up to ${counts.queued} opted-in recipients?`)) run('send');
        }}><Send size={15} /> {busy ? 'Processing…' : 'Send campaign'}</button>
      </div>}
      <p role="status" className="text-sm text-white/70">{feedback}</p>
    </section>
  </div>;
}
