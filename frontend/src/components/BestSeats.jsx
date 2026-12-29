import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Bell, Box, ExternalLink } from 'lucide-react';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import { seatMapRows, seatName } from '../seatMapGeometry';
import { bookMyShowSeatUrl, groupSeatTimings, lowestOpenPrice, mappedSeatCounts, pickSeatSession, seatMapAge, showMinutes, showPrice, showtimeKey, ticketPriceBands } from '../showtimeFilters';
import { hallView, viewScore } from '../viewScore';
import CinemaLogo from './CinemaLogo';
import SeatViewer from './SeatViewer';
import SeatPreview from './SeatPreview';

const count = 2;
const ticketPrice = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger',
});
const layoutCache = new Map();
const previewQueue = [];
let activeChecks = 0;

function drainPreviews() {
  while (activeChecks < 4 && previewQueue.length) {
    const { session, signal, resolve, reject } = previewQueue.shift();
    if (signal.aborted) {
      resolve(null);
      continue;
    }
    activeChecks++;
    seatLayout(session, { count }, { signal }).then(resolve, reject).finally(() => {
      activeChecks--;
      drainPreviews();
    });
  }
}

function requestLayout(session, signal) {
  return new Promise((resolve, reject) => {
    previewQueue.push({ session, signal, resolve, reject });
    drainPreviews();
  });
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

export default function BestSeats({ shows, onAlert, movie }) {
  const [checks, setChecks] = useState(() => new Map());
  const [completedBatch, setCompletedBatch] = useState(null);
  const touchedBatch = useRef(null);
  const reducedMotion = useReducedMotion();
  const theatres = useMemo(() => {
    const grouped = new Map();
    for (const session of shows) {
      if (!grouped.has(session.theatre)) grouped.set(session.theatre, []);
      grouped.get(session.theatre).push(session);
    }
    return [...grouped].map(([theatre, sessions]) => [
      theatre, groupSeatTimings(sessions), sessions.some((session) => session.sid),
    ]);
  }, [shows]);
  const reportCheck = useCallback((theatre, timings, status) => {
    setChecks((previous) => {
      const current = previous.get(theatre);
      if (!status && !current) return previous;
      if (current?.timings === timings && current.status === status) return previous;
      const next = new Map(previous);
      if (status) next.set(theatre, { timings, status });
      else next.delete(theatre);
      return next;
    });
  }, []);
  const checkFor = ([theatre, timings, canCheck]) => {
    const check = checks.get(theatre);
    return check?.timings === timings ? check : { status: canCheck ? 'loading' : null };
  };
  const statuses = theatres.map((entry) => checkFor(entry).status);
  const pending = statuses.filter((status) => status === 'loading').length;
  const checked = statuses.filter((status) => status === 'preview' || status === 'checked').length;
  const progress = pending ? checked / (checked + pending) * 100 : 0;
  const revealPreviews = pending === 0 || completedBatch?.theatres === theatres;
  useLayoutEffect(() => {
    if (pending > 0 || completedBatch?.theatres === theatres) return;
    // Sort once per list. Later checks, or a timing already picked, must not move cards.
    const rank = (entry) => Number(checkFor(entry).status === 'preview');
    setCompletedBatch({ theatres, ordered: touchedBatch.current === theatres
      ? theatres : [...theatres].sort((a, b) => rank(b) - rank(a)) });
  });
  const ordered = completedBatch?.theatres === theatres ? completedBatch.ordered : theatres;

  return <div className="space-y-3">
    <div className="space-y-2 text-xs text-white/65 empty:hidden" role="status">
      {!revealPreviews && <>
        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
          <span>Checking seat maps…</span>
          <span>{checked} of {checked + pending} checked</span>
        </div>
        <div aria-hidden="true" className="relative h-1 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-white/70 transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: progress + '%' }} />
          <div className="progress-sweep absolute inset-y-0 left-0 w-1/4 rounded-full bg-white/30 motion-reduce:animate-none" />
        </div>
      </>}
    </div>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {ordered.map(([theatre, timings]) => (
        <ShowtimeCard key={theatre} theatre={theatre} timings={timings} reducedMotion={reducedMotion} revealPreviews={revealPreviews}
          onAlert={onAlert} onCheck={reportCheck} onPick={() => { touchedBatch.current = theatres; }} movie={movie} />
      ))}
    </div>
  </div>;
}

function ShowtimeCard({ theatre, timings, reducedMotion, revealPreviews, onAlert, onCheck, onPick, movie }) {
  const [selection, setSelection] = useState(null);
  const [result, setResult] = useState(null);
  const [show, setShow] = useState(null);
  const card = useRef(null);
  const footer = useRef(null);
  const pinned = useRef(null);
  const [minHeight, setMinHeight] = useState(null);
  const selectedKey = timings.has(selection) ? selection : timings.keys().next().value;
  const options = timings.get(selectedKey);
  const preferred = pickSeatSession(options);
  const identity = JSON.stringify(options.map(showtimeKey));
  const selectedResult = result?.identity === identity ? result : null;
  const session = selectedResult?.session ?? preferred;
  const loading = options.some((option) => option.sid) && !selectedResult;
  const readyLayout = selectedResult?.layout;
  const previewReady = Boolean(readyLayout?.rows?.length || readyLayout?.summary?.preview?.length);
  const layout = revealPreviews ? readyLayout : null;
  const hasPreview = revealPreviews && previewReady;
  const status = loading ? 'loading' : previewReady ? 'preview' : 'checked';

  useLayoutEffect(() => {
    onCheck(theatre, timings, status);
  }, [theatre, timings, status, onCheck]);

  useEffect(() => {
    if (!options.some((option) => option.sid)) return;
    const controller = new AbortController();
    async function load() {
      // Try another provider only when its listing was grouped into this timing.
      const alternate = pickSeatSession(options.filter((option) => option.platform !== preferred.platform));
      const candidates = [preferred, alternate, ...options.filter((option) => option !== preferred && option !== alternate)];
      let summaryResult;
      for (const candidate of candidates) {
        if (!candidate?.sid) continue;
        const cached = layoutCache.get(showtimeKey(candidate));
        if (cached?.expires > Date.now()) {
          const match = { identity, session: candidate, layout: cached.layout };
          if (cached.layout.rows?.length) {
            setResult(match);
            return;
          }
          summaryResult ??= match;
        }
      }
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
        if (next?.rows?.length) {
          setResult({ identity, session: candidate, layout: next });
          return;
        }
        if (next?.summary) summaryResult ??= { identity, session: candidate, layout: next };
      }
      if (!controller.signal.aborted) setResult(summaryResult ?? { identity, layout: null });
    }
    load();
    return () => { controller.abort(); };
  }, [identity, options, preferred]);

  const rows = useMemo(() => seatMapRows(layout?.rows), [layout?.rows]);
  const summary = rows.length ? null : layout?.summary;
  const best = summary
    ? (summary.seats?.length === count ? {} : null)
    : rows.length ? recommendSeats(rows, count, { screenSide: layout.screen_side }) : null;

  const meta = [session.language, session.format, session.audi, layout?.map_source === 'district' && 'Seats from District'].filter(Boolean).join(' · ');

  const seats = rows.flatMap((row) => row.seats);
  const mapped = mappedSeatCounts(seats);
  const total = summary?.total ?? (mapped.total || session.total);
  const available = summary?.available ?? (mapped.total ? mapped.available : session.avail);
  const seatLabels = best ? (summary?.seats ?? best.seats.map((seat) => seatName(rows[best.rowIndex].label, seat.label))) : [];
  const view = best?.seats ? viewScore(hallView(rows, layout.screen_side), best.rowIndex,
    (best.seats[0].column + best.seats.at(-1).column) / 2) : null;
  const zone = summary?.area || best?.seats?.[0]?.section || '';
  const price = summary?.price ?? best?.seats?.[0]?.price;
  const seatText = seatLabels.length > 1 && seatLabels.length <= 3 ? seatLabels.join('–') : seatLabels.join(' · ');
  const platformUrl = bookMyShowSeatUrl(session) || session.url;
  const availability = mapped.unknown && !summary ? (available > 0 ? available + ' confirmed free' : null)
    : available === 0 ? 'Sold out' : Number.isInteger(available) && available > 0
    ? (Number.isInteger(total) && total >= available ? available + ' of ' + total + ' free' : available + ' seats free')
    : null;
  const waiting = loading || Boolean(session.sid && !revealPreviews);
  const oldMap = layout?.stale ? seatMapAge(layout) : '';
  const priceBands = ticketPriceBands(session, readyLayout);
  const openPrice = lowestOpenPrice(priceBands);
  const fromPrice = openPrice === undefined ? showPrice(session) : openPrice;

  // Hold the card's height so the timing buttons stay put while new seats load.
  useEffect(() => {
    if (minHeight === null) return;
    const release = () => setMinHeight(null);
    window.addEventListener('resize', release);
    return () => window.removeEventListener('resize', release);
  }, [minHeight]);

  const footerPosition = () => footer.current.getBoundingClientRect().top + window.scrollY;

  // If the new timing needs a taller card, scroll by the difference so the buttons do not move.
  useLayoutEffect(() => {
    if (pinned.current === null) return;
    const position = footerPosition();
    window.scrollBy({ top: position - pinned.current, behavior: 'instant' });
    pinned.current = loading ? position : null;
  }, [selectedKey, loading]);

  function pickTiming(key) {
    if (key === selectedKey) return;
    onPick();
    pinned.current = footerPosition();
    setMinHeight(card.current.offsetHeight);
    setSelection(key);
  }

  function openSeats(in3D = false) {
    setShow({ session, layout: readyLayout, in3D });
  }

  return <article ref={card} aria-busy={loading} style={minHeight ? { minHeight } : undefined}
    className="flex flex-col gap-3 overflow-hidden rounded-2xl border border-white/10 bg-[#121317] p-4">
    <header className="flex items-center gap-3">
      <CinemaLogo name={session.theatre} city={session.city} icon={session.theatreIcon} />
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-bold leading-tight" title={session.theatre}>{session.theatre}</h3>
        {meta && <p className="mt-0.5 truncate text-xs text-white/60" title={meta}>{meta}</p>}
      </div>
      <button type="button" onClick={() => onAlert?.(session.theatre)} title="Set alert"
        aria-label={'Set alert for ' + session.theatre}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
        <Bell size={17} />
      </button>
    </header>

    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-xl font-extrabold leading-none tabular-nums">{session.time}</span>
          {availability && <span className={'text-xs font-semibold ' + (availability === 'Sold out' ? 'text-accent-300' : 'text-emerald-400')}>{availability}</span>}
        </p>
        <p className="mt-2.5 text-sm font-bold text-white">
          {best && <span className="font-normal text-white/60">Best seats </span>}
          {seatText || (openPrice === null || available === 0 ? 'No seats left'
            : Number.isFinite(fromPrice) ? 'From ' + ticketPrice.format(fromPrice) : 'Cinema booking')}
        </p>
        <p className="mt-0.5 text-xs text-white/60">
          {[zone, Number.isFinite(price) && `₹${Math.round(price * count).toLocaleString('en-IN')} for ${count}`]
            .filter(Boolean).join(' · ') || (waiting ? 'Checking seats…' : session.platformLabel)}
        </p>
        {oldMap && <p className="mt-1 text-xs text-white/60">Seats {oldMap}</p>}
        {view && <p className="mt-1 text-xs font-semibold text-emerald-400"><span className="tabular-nums">{view.score}</span>/100 · {view.quality}</p>}
      </div>
      {hasPreview
        ? <motion.button type="button" onClick={() => openSeats()} aria-haspopup="dialog"
            aria-label={`View seats for ${session.theatre} at ${session.time}`}
            className="w-32 shrink-0 rounded-lg transition-colors hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-300 sm:w-40"
            initial={reducedMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.14, ease: 'easeOut' }}>
          <SeatPreview rows={rows} best={best} summary={summary} screenSide={layout?.screen_side}
            className="block h-auto w-full" />
        </motion.button>
        : waiting && <div role="status" aria-label={'Fetching seat layout for ' + session.theatre}
            className="grid aspect-[224/132] w-32 shrink-0 place-items-center rounded-xl bg-white/[0.045] sm:w-40">
          <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-white/70 motion-reduce:animate-none" />
        </div>}
    </div>

    {priceBands.length > 0 && <ul aria-label="Tickets left at each price" className="no-scrollbar -mx-4 flex gap-x-4 overflow-x-auto px-4 text-xs">
      {priceBands.map(({ price: bandPrice, available: remaining, partial }) => (
        <li key={bandPrice} className="shrink-0 whitespace-nowrap">
          <b className="font-bold tabular-nums text-white">{ticketPrice.format(bandPrice)}</b>{' '}
          {remaining === 0 && <span className="text-white/50">sold out</span>}
          {remaining > 0 && <span className="tabular-nums text-white/60">{remaining} {partial ? 'confirmed' : 'left'}</span>}
        </li>
      ))}
    </ul>}

    <div className="flex gap-2">
      {readyLayout && session.sid ? <button type="button" onClick={() => openSeats()}
        className="btn-primary flex-1 rounded-xl px-4 py-2.5 text-sm">
        View seats
      </button> : platformUrl && <a href={platformUrl} target="_blank" rel="noopener noreferrer"
        className="btn-outline flex-1 rounded-xl px-4 py-2.5 text-sm">
        Check on {session.platformLabel} <ExternalLink size={15} />
      </a>}
      {session.sid && readyLayout?.rows?.length > 0 && <button type="button" onClick={() => openSeats(true)}
        aria-label={`3D theatre for ${session.theatre} at ${session.time}`}
        className="btn-outline rounded-xl px-4 py-2.5 text-sm">
        <Box size={15} aria-hidden="true" /> 3D
      </button>}
    </div>
    <footer ref={footer} className={'no-scrollbar -mx-4 mt-auto items-center gap-2 overflow-x-auto border-t border-white/10 px-4 pt-3 sm:flex-wrap ' + (timings.size > 1 ? 'flex' : 'hidden')}>
      {[...timings].map(([key, options]) => (
        <button key={key} type="button" aria-pressed={key === selectedKey}
          onClick={() => pickTiming(key)}
          className={'shrink-0 rounded-lg border px-2.5 py-2 text-xs font-semibold tabular-nums transition-colors focus-visible:outline focus-visible:outline-accent-300 ' +
            (key === selectedKey ? 'border-white bg-white text-dark-950' : 'border-white/15 bg-white/5 text-white/75 hover:border-white/40')}>
          {options[0].time || 'Time pending'}
          {[...timings.values()].some((other) => other !== options && showMinutes(other[0]) === showMinutes(options[0])) &&
            <span className="ml-1 text-[10px]">{[options[0].language, options[0].format].filter(Boolean).join(' · ')}</span>}
        </button>
      ))}
    </footer>
    {show && <SeatViewer key={showtimeKey(show.session)} show={show.session} initialLayout={show.layout}
      movie={movie} onClose={() => setShow(null)} initialPartySize={count} initial3D={show.in3D} />}
  </article>;
}
