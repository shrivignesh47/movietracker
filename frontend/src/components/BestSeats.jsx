import { useEffect, useState } from 'react';
import { Armchair, ArrowUpRight, RefreshCw } from 'lucide-react';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import { showMinutes, showPrice, showtimeKey } from '../showtimeFilters';
import SeatViewer from './SeatViewer';
import SeatPreview from './SeatPreview';

const batchSize = 12;

export default function BestSeats({ shows }) {
  const [count, setCount] = useState(2);
  const [centreOnly, setCentreOnly] = useState(false);
  const [skipFront, setSkipFront] = useState(false);
  const [limit, setLimit] = useState(batchSize);
  const [attempt, retry] = useState(0);
  const [scans, setScans] = useState([]);
  const [show, setShow] = useState(null);
  const settings = { centreOnly, skipFront };

  useEffect(() => {
    let cancelled = false;
    setScans([]);
    async function check() {
      const candidates = shows.slice(0, limit);
      for (let offset = 0; offset < candidates.length && !cancelled; offset += 4) {
        const batch = await Promise.all(candidates.slice(offset, offset + 4).map(async (session) => {
          try {
            const { data } = await seatLayout(session, { count, centreOnly, skipFront });
            return { session, layout: data?.available && (data.rows?.length || data.summary) ? data : null };
          } catch {
            return { session, layout: null };
          }
        }));
        if (!cancelled) setScans((previous) => [...previous, ...batch]);
        // An entirely unavailable first batch usually means the feed is offline.
      }
    }
    check();
    return () => { cancelled = true; };
  }, [shows, limit, attempt, count, centreOnly, skipFront]);

  const completed = scans.length >= Math.min(shows.length, limit);
  const ranked = scans.flatMap(({ session, layout }) => {
    if (!layout) return [];
    if (layout.summary) {
      if (layout.summary.seats.length !== count) return [];
      return [{ session, layout, best: { score: (100 - layout.summary.score) / 100 } }];
    }
    const best = recommendSeats(layout.rows, count, { ...settings, screenSide: layout.screen_side });
    return best ? [{ session, best, layout }] : [];
  }).sort((a, b) => a.best.score - b.best.score || showPrice(a.session) - showPrice(b.session));
  const times = new Set();
  const matches = ranked.filter(({ session }) => {
    const minutes = showMinutes(session);
    const key = JSON.stringify([session.theatre, Number.isFinite(minutes) ? minutes : session.time]);
    if (times.has(key)) return false;
    times.add(key);
    return true;
  });
  const unavailable = scans.filter(({ layout }) => !layout).length;

  return <div className="space-y-4">
    <aside className="glass-panel flex flex-wrap items-end gap-4 p-4" aria-label="Seat preferences">
      <label className="block text-sm font-semibold">
        Seats together
        <select className="glass-input mt-2" value={count} onChange={(event) => setCount(Number(event.target.value))}>
          {[1, 2, 3, 4, 5, 6].map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-pink-500" checked={centreOnly} onChange={(event) => setCentreOnly(event.target.checked)} /> Centre seats only</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-pink-500" checked={skipFront} onChange={(event) => setSkipFront(event.target.checked)} /> Skip the front rows</label>
      <button type="button" onClick={() => retry((value) => value + 1)} className="btn-outline px-3 py-2 text-xs" disabled={!completed || !shows.length}>
        <RefreshCw size={14} /> Refresh seat results
      </button>
    </aside>
    <div className="min-w-0 space-y-3">
      <p role="status" className="text-sm text-white/65">
        {!shows.length ? 'No eligible showtimes match these filters.' :
          `${matches.length} matching showtimes · ${scans.length} of ${shows.length} listings checked${unavailable ? ` · ${unavailable} without seat maps` : ''}${completed ? '' : ' · Checking…'}`}
      </p>
      {completed && scans.length > 0 && !matches.length && <p className="glass-panel p-5 text-sm text-white/70">
        {unavailable === scans.length ? 'Seat maps are unavailable for the shows checked. Open All shows to check seats on the booking platform.' : 'No seats together match your preferences for the shows checked.'}
      </p>}
      {matches.length > 0 && <div className="grid gap-3 xl:grid-cols-2">
        {matches.map(({ session, best, layout }) => {
          const summary = layout.summary;
          const available = summary?.available ?? layout.rows.reduce((total, row) => total + row.seats.filter((seat) => seat.status === 'available').length, 0);
          const seatLabels = summary?.seats ?? best.seats.map((seat) => seat.label);
          return <article key={showtimeKey(session)} className="glass-panel flex flex-col gap-3 border-accent-500/25 p-4">
            <header className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
              <div><h3 className="font-bold leading-tight">{session.theatre}</h3>
                <p className="mt-1 text-xs text-white/65">{[session.platformLabel, session.language, session.format].filter(Boolean).join(' · ')}</p></div>
              <span className="shrink-0 font-bold tabular-nums">{session.time}</span>
            </header>
            <div className="flex grow items-center justify-between gap-2">
              <div><p className="text-xs text-white/60">Recommended {summary ? summary.row && '· Row ' + summary.row : '· Row ' + layout.rows[best.rowIndex].label}</p>
                <p className="mt-1 flex items-center gap-2 text-xl font-bold text-emerald-300"><Armchair size={16} /> {seatLabels.join(' · ')}</p>
                <p className="mt-1 text-xs text-white/65">{[summary?.area, summary?.price && '₹' + (summary.price * count).toLocaleString('en-IN') + ' for ' + count, available + ' seats available'].filter(Boolean).join(' · ')}</p></div>
              <SeatPreview rows={layout.rows} best={best} summary={summary} />
            </div>
            <button type="button" className="btn-outline self-end px-3 py-2 text-sm" onClick={() => setShow(session)}>View seats <ArrowUpRight size={15} /></button>
          </article>;
        })}
      </div>}
      {scans.some(({ layout }) => layout?.summary && !layout.summary.seats.length) && <div className="grid gap-3 xl:grid-cols-2">
        {scans.filter(({ layout }) => layout?.summary && !layout.summary.seats.length).map(({ session, layout }) => <article
          key={showtimeKey(session)} className="glass-panel flex items-center justify-between gap-3 p-4">
          <div><h3 className="font-bold">{session.theatre}</h3><p className="text-xs text-white/65">{session.time} · {session.platformLabel}</p>
            <p className="mt-2 text-sm">{layout.summary.available} of {layout.summary.total} seats available</p>
            <p className="text-xs text-white/65">No group matches your filters</p>
            <button type="button" className="mt-2 text-sm font-semibold text-accent-300" onClick={() => setShow(session)}>View seats</button></div>
          <SeatPreview rows={layout.rows} summary={layout.summary} />
        </article>)}
      </div>}
      {completed && scans.length === limit && limit < shows.length && <button type="button" className="btn-outline" onClick={() => setLimit((value) => value + batchSize)}>Check more showtimes</button>}
    </div>
    {show && <SeatViewer key={showtimeKey(show)} show={show} onClose={() => setShow(null)} initialPartySize={count} preferences={settings} />}
  </div>;
}
