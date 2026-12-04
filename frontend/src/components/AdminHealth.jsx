import { useEffect, useState } from 'react';
import { Activity, Radio, Send } from 'lucide-react';
import { admin } from '../api';

export const adminDate = (value) => value
  ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
  : '—';

export default function AdminHealth({ refreshMs = 30000, refreshKey = 0 } = {}) {
  const [health, setHealth] = useState(null);
  const [failed, setFailed] = useState(false);
  const [samples, setSamples] = useState([]);

  useEffect(() => {
    let mounted = true;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      const started = performance.now();
      try {
        const { data } = await admin.health();
        // Older deployments return the tracker list for every admin request.
        if (typeof data?.telegram?.status !== 'string' ||
            typeof data.telegram.webhook !== 'string') {
          if (mounted) setFailed(true);
          return;
        }
        if (mounted) {
          setHealth(data);
          const rtt = Math.round(performance.now() - started);
          setSamples((previous) => [...previous.slice(-7), rtt]);
          setFailed(false);
        }
      } catch {
        if (mounted) setFailed(true);
      } finally {
        pending = false;
      }
    }
    refresh();
    const timer = refreshMs > 0 ? setInterval(refresh, refreshMs) : null;
    return () => { mounted = false; clearInterval(timer); };
  }, [refreshMs, refreshKey]);

  if (failed) return <p role="alert" className="text-sm text-amber-400">Telegram and scanner health are unavailable.</p>;
  if (!health) return <p role="status" className="text-sm text-white/50">Checking Telegram and scanner health…</p>;

  const { scanner, telegram, delivery_queue: deliveryQueue } = health;
  const scannerRunning = scanner?.locked_at && Date.now() - Date.parse(scanner.locked_at) < 300_000;
  const scannerOverdue = scanner?.last_run_at && Date.now() - Date.parse(scanner.last_run_at) > 300_000;
  const last = samples.at(-1);
  const scale = Math.max(1, ...samples);
  return (
    <div className="space-y-3">
      <HealthCard icon={Activity} title="API latency">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-2xl font-bold tabular-nums">{last} <span className="text-sm text-white/60">ms</span></p>
            <p className="text-xs text-white/60">Browser round trip</p>
          </div>
          <div className="flex h-10 items-end gap-1" aria-hidden="true">
            {samples.map((sample, index) => <span key={index} className="w-1.5 rounded-sm bg-accent-400/80"
              style={{ height: Math.max(8, sample / scale * 100) + '%' }} />)}
          </div>
        </div>
        <p className="mt-2 text-xs text-white/60">
          Average {Math.round(samples.reduce((sum, sample) => sum + sample, 0) / samples.length)} ms
          {health.server_ms != null && ` · Server ${health.server_ms} ms`}
        </p>
      </HealthCard>
      <HealthCard icon={Send} title="Telegram bot" status={telegram.status} healthy={telegram.status === 'Reachable'}>
        {telegram.username && <p className="break-all text-xs text-white/60">@{telegram.username}</p>}
        <p className="text-xs text-white/70">Webhook {telegram.webhook.toLowerCase()} · {telegram.linked_accounts} linked accounts</p>
        {telegram.pending_updates != null && <p className="text-xs text-white/60">{telegram.pending_updates} pending updates</p>}
        {deliveryQueue && <p className="text-xs text-white/70">{deliveryQueue.queued} alerts queued for delivery</p>}
        {deliveryQueue?.oldest_at && <p className="text-xs text-white/60">Oldest queued {adminDate(deliveryQueue.oldest_at)} IST</p>}
        {deliveryQueue?.retry_at && <p className="text-xs text-amber-300">Telegram rate limit until {adminDate(deliveryQueue.retry_at)} IST</p>}
        {telegram.last_webhook_error_at && <p className="text-xs text-amber-300">Last webhook error {adminDate(telegram.last_webhook_error_at)} IST</p>}
      </HealthCard>
      <HealthCard icon={Radio} title="Alert scanner"
        status={scannerRunning ? 'Scanning' : scannerOverdue ? 'Overdue' : scanner?.last_run_at ? 'On schedule' : 'Waiting'}
        healthy={scannerRunning || (!!scanner?.last_run_at && !scannerOverdue)}>
        <p className="text-xs text-white/70">{scanner?.last_run_at ? 'Last run ' + adminDate(scanner.last_run_at) + ' IST' : 'No scan recorded'}</p>
        {scanner?.last_run_ms != null && <p className="text-xs text-white/60">Run time {(scanner.last_run_ms / 1000).toFixed(1)} s</p>}
      </HealthCard>
    </div>
  );
}

function HealthCard({ icon: Icon, title, status, healthy, children }) {
  return (
    <section className="admin-card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-md bg-white/5 text-accent-300">
          <Icon size={15} aria-hidden="true" />
        </span>
        <h3 className="text-sm font-bold">{title}</h3>
        {status && <span className={`ml-auto rounded-full px-2 py-1 text-[11px] font-semibold ${
          healthy ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-200'
        }`}>{status}</span>}
      </div>
      <div className="space-y-1">{children}</div>
    </section>
  );
}
