import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Bell, ExternalLink } from 'lucide-react';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import { bookMyShowSeatUrl, groupSeatTimings, pickSeatSession, showMinutes, showPrice, showtimeKey, theatreInitials } from '../showtimeFilters';
import SeatViewer, { seatMetrics } from './SeatViewer';
import SeatPreview from './SeatPreview';

const count = 2;
const layoutCache = new Map();
let bookMyShowQueue = Promise.resolve();

function requestLayout(session, signal) {
  const run = () => signal.aborted ? null : seatLayout(session, { count }, { signal });
  if (session.platform !== 'bookmyshow') return Promise.resolve(run());
  const request = bookMyShowQueue.then(run);
  bookMyShowQueue = request.then(() => undefined, () => undefined);
  return request;
}

/** Placeholder card while seat layouts stream in from the server. */
export function CardSkeleton() {
  return (
    <article aria-hidden="true" className="animate-pulse overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0d]">
      <div className="flex gap-3 p-3.5">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="h-9 w-9 shrink-0 rounded-lg bg-white/10" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="h-3.5 w-2/3 rounded-full bg-white/10" />
              <div className="h-2.5 w-1/3 rounded-full bg-white/[0.06]" />
            </div>
            <div className="space-y-1.5">
              <div className="ml-auto h-3.5 w-14 rounded-full bg-white/10" />
              <div className="ml-auto h-2.5 w-16 rounded-full bg-white/[0.06]" />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="h-2 w-16 rounded-full bg-white/[0.06]" />
            <div className="h-5 w-28 rounded-full bg-white/10" />
            <div className="h-2.5 w-36 rounded-full bg-white/[0.06]" />
          </div>
          <div className="flex gap-1.5">
            <div className="h-5 w-20 rounded-md bg-white/[0.06]" />
            <div className="h-5 w-24 rounded-md bg-white/[0.06]" />
            <div className="h-5 w-16 rounded-md bg-white/[0.06]" />
          </div>
        </div>
        <div className="flex w-28 shrink-0 flex-col items-end justify-between gap-2 sm:w-32">
          <div className="h-16 w-full rounded-lg bg-white/[0.06]" />
          <div className="h-6 w-20 rounded-full bg-white/[0.06]" />
        </div>
      </div>
      <div className="flex items-center gap-1.5 border-t border-white/10 px-3 py-2.5">
        <div className="h-6 w-14 rounded-full bg-white/[0.06]" />
        <div className="h-6 w-14 rounded-full bg-white/[0.06]" />
        <div className="h-6 w-14 rounded-full bg-white/[0.06]" />
        <div className="ml-auto h-6 w-20 rounded-full bg-white/[0.06]" />
      </div>
    </article>
  );
}

export default function BestSeats({ shows, onAlert }) {
  const [previews, setPreviews] = useState(() => new Map());
  const theatres = useMemo(() => {
    const grouped = new Map();
    for (const session of shows) {
      if (!grouped.has(session.theatre)) grouped.set(session.theatre, []);
      grouped.get(session.theatre).push(session);
    }
    return [...grouped].map(([theatre, sessions]) => [theatre, groupSeatTimings(sessions)]);
  }, [shows]);
  const reportPreview = useCallback((theatre, timings, available) => {
    setPreviews((previous) => {
      if (!available && !previous.has(theatre)) return previous;
      if (available && previous.get(theatre) === timings) return previous;
      const next = new Map(previous);
      if (available) next.set(theatre, timings);
      else next.delete(theatre);
      return next;
    });
  }, []);
  const hasPreview = ([theatre, timings]) => previews.get(theatre) === timings;
  const ordered = [...theatres].sort((a, b) => Number(hasPreview(b)) - Number(hasPreview(a)));

  return <div className="grid gap-4">
    {ordered.map(([theatre, timings], index) => (
      <ShowtimeCard key={theatre} theatre={theatre} timings={timings} index={index}
        onAlert={onAlert} onPreview={reportPreview} />
    ))}
  </div>;
}

function ShowtimeCard({ theatre, timings, index, onAlert, onPreview }) {
  const [selection, setSelection] = useState(null);
  const [result, setResult] = useState(null);
  const [show, setShow] = useState(null);
  const [visible, setVisible] = useState(false);
  const card = useRef(null);
  const selectedKey = timings.has(selection) ? selection : timings.keys().next().value;
  const options = timings.get(selectedKey);
  const preferred = pickSeatSession(options);
  const identity = JSON.stringify(options.map(showtimeKey));
  const selectedResult = result?.identity === identity ? result : null;
  const session = selectedResult?.session ?? preferred;
  const loading = visible && options.some((option) => option.sid) && !selectedResult;
  const layout = selectedResult?.layout ?? null;
  const hasPreview = Boolean(layout?.rows?.length || layout?.summary?.preview?.length);

  useEffect(() => {
    onPreview(theatre, timings, hasPreview);
  }, [theatre, timings, hasPreview, onPreview]);

  useEffect(() => {
    if (visible) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true);
    }, { rootMargin: '160px' });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !options.some((option) => option.sid)) return;
    const controller = new AbortController();
    async function load() {
      // Try another provider only when its listing was grouped into this timing.
      const alternate = pickSeatSession(options.filter((option) => option.platform !== preferred.platform));
      const candidates = [preferred, alternate, ...options.filter((option) => option !== preferred && option !== alternate)];
      for (const candidate of candidates) {
        if (!candidate?.sid || controller.signal.aborted) continue;
        const key = showtimeKey(candidate);
        const cached = layoutCache.get(key);
        let next = cached?.expires > Date.now() ? cached.layout : null;
        if (!next) {
          const response = await requestLayout(candidate, controller.signal).catch(() => null);
          const data = response?.data;
          if (data?.available && (data.rows?.length || data.summary)) {
            next = data;
            if (layoutCache.size >= 200) layoutCache.delete(layoutCache.keys().next().value);
            layoutCache.set(key, { layout: next, expires: Date.now() + 30_000 });
          }
        }
        if (controller.signal.aborted) return;
        if (next) {
          setResult({ identity, session: candidate, layout: next });
          return;
        }
      }
      if (!controller.signal.aborted) setResult({ identity, layout: null });
    }
    load();
    return () => { controller.abort(); };
  }, [identity, options, preferred, visible]);

  const best = layout?.summary
    ? (layout.summary.seats?.length === count ? {} : null)
    : layout?.rows?.length ? recommendSeats(layout.rows, count, { screenSide: layout.screen_side }) : null;

  const meta = [session.language, session.format, session.audi].filter(Boolean).join(' · ');
  const entrance = {
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.32, delay: Math.min(index, 6) * 0.04, ease: 'easeOut' },
  };

  const rows = layout?.rows ?? [];
  const summary = layout?.summary;
  const seats = rows.flatMap((row) => row.seats);
  const total = summary?.total ?? (seats.length || session.total);
  const available = summary?.available ?? (seats.length && !seats.some((seat) => seat.status === 'unknown')
    ? seats.filter((seat) => seat.status === 'available').length : session.avail);
  const seatLabels = best ? (summary?.seats ?? best.seats.map((seat) => seat.label)) : [];
  const columns = Math.max(1, ...seats.map((seat) => seat.column));
  const metrics = best?.seats
    ? seatMetrics(rows.length, columns, layout.screen_side === 'bottom', best.rowIndex,
      (best.seats[0].column + best.seats.at(-1).column) / 2)
    : null;
  const zone = summary?.area || best?.seats?.[0]?.section || '';
  const price = summary?.price ?? best?.seats?.[0]?.price;
  const seatText = seatLabels.length > 1 && seatLabels.length <= 3 ? seatLabels.join('–') : seatLabels.join(' · ');
  const platformUrl = bookMyShowSeatUrl(session) || session.url;
  const availability = available === 0 ? 'Sold out' : Number.isInteger(available) && available > 0
    ? (Number.isInteger(total) && total >= available ? available + ' of ' + total + ' free' : available + ' seats free')
    : 'Availability unverified';
  const listedPrice = showPrice(session);

  return <motion.article ref={card} {...entrance}
    className={'glass-panel flex flex-col gap-4 overflow-hidden p-4 sm:p-5 ' + (best ? 'border-[#ff5a4e]/45' : 'border-accent-500/25')}>
    <header className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-black/40 text-xs font-black tracking-wide text-white/70">
          {theatreInitials(session.theatre)}
        </span>
        <div className="min-w-0">
          <h3 className="truncate font-bold leading-tight" title={session.theatre}>{session.theatre}</h3>
          {meta && <p className="mt-0.5 truncate text-xs text-white/55" title={meta}>{meta}</p>}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-lg font-black leading-none tabular-nums">{session.time}</p>
        <p className="mt-1 text-xs font-semibold text-[#43c085]">{availability}</p>
      </div>
    </header>

    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs text-white/50">{best ? 'Best seats' : 'Show details'}</p>
        <p className="mt-1 text-2xl font-black leading-none tracking-tight text-white">{seatText || (Number.isFinite(listedPrice) ? 'From ₹' + listedPrice : 'Cinema booking')}</p>
        <p className="mt-1.5 text-sm text-white/60">
          {[zone, Number.isFinite(price) && `₹${Math.round(price * count).toLocaleString('en-IN')} for ${count}`]
            .filter(Boolean).join(' · ') || (loading ? 'Checking seats…' : meta || session.platformLabel)}
        </p>
      </div>
      {hasPreview
        ? <SeatPreview rows={rows} best={best} summary={summary} screenSide={layout?.screen_side}
            className="h-auto w-28 shrink-0 sm:w-44" label={'Seat layout for ' + session.theatre} />
        : loading && <div aria-hidden="true" className="aspect-[8/5] w-24 shrink-0 animate-pulse rounded-xl bg-white/5 sm:w-36" />}
    </div>

    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {best && <span className="rounded-md border border-[#43c085]/40 bg-[#10281c] px-2 py-1 font-bold text-[#43c085]">
          {metrics ? metrics.quality : 'Great seats'}
        </span>}
        <span className="text-white/45">{session.platformLabel}</span>
      </div>
      {layout && session.sid ? <button type="button" onClick={() => setShow(session)}
        className="flex items-center gap-1 text-sm font-bold text-[#ff5a4e] hover:text-[#ff7a70] focus-visible:outline focus-visible:outline-accent-300">
        View seats <ArrowUpRight size={15} />
      </button> : platformUrl && <a href={platformUrl} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-1 text-sm font-bold text-[#ff5a4e] hover:text-[#ff7a70]">
        Check on {session.platformLabel} <ExternalLink size={15} />
      </a>}
    </div>
    <footer className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
      {[...timings].map(([key, options]) => (
        <button key={key} type="button" aria-pressed={key === selectedKey}
          onClick={() => { setVisible(true); setSelection(key); }}
          className={'rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums transition focus-visible:outline focus-visible:outline-accent-300 ' +
            (key === selectedKey ? 'border-accent-400/50 bg-accent-500/15 text-accent-200' : 'border-white/15 bg-white/5 text-white/75 hover:border-white/40')}>
          {options[0].time || 'Time pending'}
          {[...timings.values()].some((other) => other !== options && showMinutes(other[0]) === showMinutes(options[0])) &&
            <span className="ml-1 text-[10px]">{[options[0].language, options[0].format].filter(Boolean).join(' · ')}</span>}
        </button>
      ))}
      <button type="button" onClick={() => onAlert?.(session.theatre)}
        aria-label={'Set alert for ' + session.theatre}
        className="ml-auto flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-white/75 hover:border-accent-400/60">
        <Bell size={13} /> Set alert
      </button>
    </footer>
    {show && <SeatViewer key={showtimeKey(show)} show={show} onClose={() => setShow(null)} initialPartySize={count} />}
  </motion.article>;
}
