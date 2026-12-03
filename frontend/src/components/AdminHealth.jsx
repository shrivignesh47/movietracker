import { useEffect, useState } from 'react';
import { admin } from '../api';

export const adminDate = (value) => value
  ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
  : '—';

export default function AdminHealth() {
  const [health, setHealth] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function refresh() {
      try {
        const { data } = await admin.health();
        if (mounted) {
          setHealth(data);
          setFailed(false);
        }
      } catch {
        if (mounted) setFailed(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { mounted = false; clearInterval(timer); };
  }, []);

  if (failed) return <p role="alert" className="text-sm text-amber-400">Telegram and scanner health are unavailable.</p>;
  if (!health) return <p role="status" className="text-sm text-white/50">Checking Telegram and scanner health…</p>;

  const { scanner, telegram } = health;
  const scannerRunning = scanner?.locked_at && Date.now() - Date.parse(scanner.locked_at) < 300_000;
  const scannerOverdue = scanner?.last_run_at && Date.now() - Date.parse(scanner.last_run_at) > 300_000;
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <section className="glass-panel rounded-2xl p-5 space-y-1">
        <h2 className="text-lg font-bold">Telegram bot · {telegram.status}</h2>
        {telegram.username && <p className="text-sm text-white/60">@{telegram.username}</p>}
        <p className="text-sm text-white/60">Webhook {telegram.webhook.toLowerCase()} · {telegram.linked_accounts} linked accounts</p>
        {telegram.pending_updates != null && <p className="text-sm text-white/60">{telegram.pending_updates} pending updates</p>}
        {telegram.last_webhook_error_at && <p className="text-sm text-amber-400">Last webhook error {adminDate(telegram.last_webhook_error_at)} IST</p>}
      </section>
      <section className="glass-panel rounded-2xl p-5 space-y-1">
        <h2 className="text-lg font-bold">Alert scanner{scannerRunning ? ' · Scanning' : ''}</h2>
        <p className="text-sm text-white/60">{scanner?.last_run_at ? 'Last run ' + adminDate(scanner.last_run_at) + ' IST' : 'No scan recorded'}</p>
        {scanner?.last_run_ms != null && <p className="text-sm text-white/60">Run time {(scanner.last_run_ms / 1000).toFixed(1)} s</p>}
      </section>
    </div>
  );
}
