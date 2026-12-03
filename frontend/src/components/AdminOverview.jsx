import { useEffect, useState } from 'react';
import { Activity, Bell, CircleDollarSign, Layers3, Monitor, Pause, RefreshCw, Send, Users } from 'lucide-react';
import { admin } from '../api';
import AdminHealth, { adminDate } from './AdminHealth';

const integer = new Intl.NumberFormat('en-IN');
export const rupees = (paise) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(paise / 100);

const dayLabel = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short', day: 'numeric', timeZone: 'Asia/Kolkata',
});
const panel = 'admin-card';

export default function AdminOverview({ trackerSummary }) {
  const [status, setStatus] = useState({ loading: true });
  const [refreshMs, setRefreshMs] = useState(30_000);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    let requestPending = false;
    async function load() {
      if (requestPending) return;
      requestPending = true;
      try {
        const { data } = await admin.operations();
        if (!data?.operations) throw new Error('Operations endpoint unavailable');
        if (active) setStatus({ data: data.operations, updated: new Date() });
      } catch {
        if (active) setStatus((previous) => ({ ...previous, loading: false, error: true }));
      } finally {
        requestPending = false;
      }
    }

    load();
    const timer = refreshMs > 0 ? setInterval(load, refreshMs) : null;
    return () => { active = false; clearInterval(timer); };
  }, [refreshMs, refreshKey]);

  const overview = status.data;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">System overview</h2>
          <p className="mt-1 text-xs text-white/50">
            {status.updated ? 'Updated ' + adminDate(status.updated) + ' IST' : 'Operations and service health'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-white/65">Refresh interval
            <select className="glass-input mt-1" value={refreshMs} onChange={(e) => setRefreshMs(Number(e.target.value))}>
              <option value={15000}>15 seconds</option>
              <option value={30000}>30 seconds</option>
              <option value={60000}>60 seconds</option>
              <option value={0}>Manual only</option>
            </select>
          </label>
          <button type="button" className="btn-outline" onClick={() => setRefreshKey((key) => key + 1)}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {overview ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric icon={Monitor} label="Active browsers" value={integer.format(overview.active_browsers)} note="Seen in the last 75 seconds" />
          <Metric icon={Users} label="Active accounts" value={integer.format(overview.active_accounts)} note={integer.format(overview.accounts) + ' registered'} />
          <Metric icon={Bell} label="Watching" value={integer.format(overview.trackers.watching)} note="Active booking trackers" />
          {overview.billing
            ? <Metric icon={CircleDollarSign} label="Gross live payments" value={rupees(overview.billing.gross_paise)} note={integer.format(overview.billing.customers) + ' paying customers'} />
            : <Metric icon={Activity} label="Telegram pushes" value={integer.format(overview.trackers.pushed)} note="Confirmed deliveries" />}
        </div>
      ) : trackerSummary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric icon={Layers3} label="Trackers loaded" value={integer.format(trackerSummary.total)} note="From the tracker list" />
          <Metric icon={Bell} label="Watching" value={integer.format(trackerSummary.watching)} note="Monitoring bookings" />
          <Metric icon={Send} label="Triggered" value={integer.format(trackerSummary.triggered)} note="Bookings opened" />
          <Metric icon={Pause} label="Paused" value={integer.format(trackerSummary.paused)} note="Monitoring suspended" />
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {overview && <SignupChart points={overview.signups} />}
          {(overview || trackerSummary) && <TrackerActivity overview={overview} fallback={trackerSummary} />}
          {status.error && <p role="status" className="admin-card px-4 py-3 text-xs text-white/60">
            {overview ? 'Last recorded analytics shown. The latest refresh failed.' : 'Site-wide analytics are unavailable until the Supabase operations update is deployed.'}
          </p>}
          {status.loading && !trackerSummary && <p role="status" className="text-sm text-white/55">Loading operations metrics...</p>}
        </div>
        <AdminHealth refreshMs={refreshMs} refreshKey={refreshKey} />
      </div>
    </div>
  );
}

function Metric({ icon: Icon, label, value, note }) {
  return (
    <section className={panel + ' flex min-w-0 items-start gap-3 p-4'}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-500/15 text-accent-300">
        <Icon size={17} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h3 className="text-xs font-semibold text-white/65">{label}</h3>
        <p className="mt-1 break-words text-2xl font-bold tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-white/50">{note}</p>
      </div>
    </section>
  );
}

function TrackerActivity({ overview, fallback }) {
  const trackers = overview?.trackers ?? fallback;
  const rows = [
    ['Watching', trackers.watching, 'bg-emerald-400'],
    [overview ? 'Telegram pushes confirmed' : 'Triggered', overview ? trackers.pushed : trackers.triggered, 'bg-accent-400'],
    ['Paused', trackers.paused, 'bg-slate-400'],
    [overview ? 'Delivery or scanner errors' : 'Expired', overview ? trackers.failed : trackers.expired, 'bg-amber-400'],
  ];
  const max = Math.max(1, ...rows.map(([, value]) => value));
  return (
    <section className={panel + ' p-5'}>
      <h3 className="font-bold">Tracker activity</h3>
      {!overview && <p className="mt-1 text-xs text-white/55">Current tracker list</p>}
      <dl className="mt-4 space-y-3 text-sm">
        {rows.map(([label, value, color]) => (
          <div key={label}>
            <div className="mb-1 flex justify-between gap-4">
              <dt className="text-white/70">{label}</dt><dd className="font-semibold tabular-nums">{integer.format(value)}</dd>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/5" aria-hidden="true">
              <div className={`h-full rounded-full ${color}`} style={{ width: value / max * 100 + '%' }} />
            </div>
          </div>
        ))}
      </dl>
      {overview?.billing && <p className="mt-4 border-t border-white/10 pt-3 text-xs text-white/60">
        {integer.format(overview.billing.payments)} successful live payments · {integer.format(overview.billing.active_plans)} active paid plans
      </p>}
    </section>
  );
}

function SignupChart({ points }) {
  const max = Math.max(1, ...points.map(({ count }) => count));
  return (
    <section className={panel + ' p-5'}>
      <h3 className="font-bold">New accounts</h3>
      <p className="mt-1 text-xs text-white/50">Last seven days in IST</p>
      <ol className="mt-4 flex gap-2" aria-label="Daily signup counts">
        {points.map(({ day, count }) => (
          <li key={day} className="flex min-w-0 flex-1 flex-col items-center">
            <span className="text-xs text-white/70 tabular-nums">{count}</span>
            <div className="my-2 flex h-24 w-full max-w-12 items-end rounded-md bg-white/5">
              <div className="w-full rounded-md bg-accent-400/85"
                style={{ height: count === 0 ? 0 : Math.max(4, count / max * 100) + '%' }} />
            </div>
            <span className="text-center text-[10px] text-white/60">{dayLabel.format(new Date(day))}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
