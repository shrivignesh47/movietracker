import { useEffect, useRef, useState, Fragment } from 'react';
import { ExternalLink, Minus, Move, Plus, RefreshCw, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import { bookMyShowSeatUrl, showtimeKey } from '../showtimeFilters';
import SeatPreview from './SeatPreview';

const seatPrice = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const districtRefreshInterval = 30_000;
const ZOOM_MIN = 0.7;
const ZOOM_MAX = 1.6;
const ZOOM_STEP = 0.15;
const POPUP_HEIGHT = 152;
const POPUP_HALF = 144;

/** Rough sightline maths for the seat popup: metres, degrees, view quality. */
export function seatMetrics(rowCount, columns, screenAtBottom, rowIndex, column) {
  const rowsFromScreen = screenAtBottom ? rowCount - 1 - rowIndex : rowIndex;
  const distance = rowsFromScreen * 0.95 + 2.5;
  const seatWidth = 0.62;
  const lateral = (column - (columns + 1) / 2) * seatWidth;
  const hallHalf = (columns * seatWidth) / 2;
  const viewAngle = Math.round(2 * Math.atan(hallHalf / Math.max(distance, 2)) * 180 / Math.PI);
  const offAngle = Math.round(Math.atan(Math.abs(lateral) / Math.max(distance, 2)) * 180 / Math.PI);
  const depthRatio = rowsFromScreen / Math.max(1, rowCount - 1);
  const quality = offAngle <= 8 && depthRatio >= 0.15 && depthRatio <= 0.85 ? 'Excellent view'
    : offAngle <= 18 ? 'Good view' : 'Fair view';
  return { distance: Math.round(distance), viewAngle, offAngle, quality };
}

export default function SeatViewer({ show, onClose, initialPartySize = 2, preferences }) {
  const dialogRef = useRef(null);
  const scrollerRef = useRef(null);
  const dragRef = useRef(null);
  const pointersRef = useRef(new Map());
  const pinchRef = useRef(null);
  const suppressClick = useRef(false);
  const [snapshot, setSnapshot] = useState(null);
  const [partySize, setPartySize] = useState(initialPartySize);
  const [rowIndex, setRowIndex] = useState(-1);
  const [selected, setSelected] = useState(null);
  const [popup, setPopup] = useState(null); // seat whose info card is open
  const [popupPos, setPopupPos] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState(true);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const [revision, setRevision] = useState(0);
  const requestKey = JSON.stringify([showtimeKey(show), show.platform === 'district' ? null : revision,
    initialPartySize, preferences?.centreOnly, preferences?.skipFront]);
  const layout = snapshot?.key === requestKey ? snapshot.layout : null;
  const refreshFailed = snapshot?.key === requestKey && snapshot.refreshFailed;
  const bmsBookingUrl = bookMyShowSeatUrl(show);
  const bookingUrl = bmsBookingUrl || show.url;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const isDistrict = show.platform === 'district';
    let timer;

    async function refresh() {
      let result = false;
      try {
        const { data } = await seatLayout(show, {
          count: initialPartySize, centreOnly: preferences?.centreOnly, skipFront: preferences?.skipFront,
        }, { signal: controller.signal });
        result = data?.available && (data.rows?.length || data.summary) ? data : false;
      } catch {
        // A failed refresh can still display the previous District snapshot.
      }
      if (controller.signal.aborted) return;
      setSnapshot((previous) => {
        const lastLayout = isDistrict && previous?.key === requestKey && previous.layout;
        return {
          key: requestKey,
          layout: result || lastLayout || false,
          refreshFailed: Boolean(!result && lastLayout),
        };
      });
      if (isDistrict) timer = window.setTimeout(refresh, districtRefreshInterval);
    }

    refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [show, requestKey, revision, initialPartySize, preferences?.centreOnly, preferences?.skipFront]);

  const rows = layout?.rows ?? [];
  const summary = rows.length === 0 ? layout?.summary : null;
  const dataScreenAtBottom = layout?.screen_side === 'bottom';
  const recommended = rows.length ? recommendSeats(rows, partySize, { ...preferences, screenSide: layout.screen_side }) : null;
  const allSeats = rows.flatMap((row) => row.seats);
  const showAvailability = layout?.availability;
  const layoutOnly = allSeats.length > 0 && allSeats.every((seat) => seat.status === 'unknown');
  const availableCount = allSeats.filter((seat) => seat.status === 'available').length;
  const columns = allSeats.length ? Math.max(...allSeats.map((seat) => seat.column)) : 0;

  // Zoom drives the seat cell size; the row-label column tracks the widest label
  // so codes like "EL · A" never wrap onto two lines.
  const seatPx = Math.max(18, Math.round(28 * zoom));
  const maxLabelLen = rows.reduce((max, row) => Math.max(max, String(row.label ?? '').length), 1);
  const labelPx = Math.max(36, Math.round(maxLabelLen * 7 * Math.min(zoom, 1.2) + 16));

  // The screen line is always drawn at the bottom, so rows render in display
  // order — front row last, sitting right above the line. `displayIndex` maps a
  // data row index onto its drawn position (seat popup sightlines use it).
  const displayIndex = (index) => (dataScreenAtBottom || rows.length < 2 ? index : rows.length - 1 - index);
  const visibleIdx = rowIndex === -1 ? rows.map((_, index) => index) : [rowIndex];
  const renderOrder = dataScreenAtBottom ? visibleIdx : [...visibleIdx].reverse();
  const screen = (
    <div className="mt-4 mb-1 grid gap-1"
      style={{ gridTemplateColumns: labelPx + 'px repeat(' + Math.max(1, columns) + ', ' + seatPx + 'px)' }}>
      <span aria-hidden="true" />
      <div className="flex flex-col items-center" style={{ gridColumn: '2 / -1' }}>
        <div className="h-[3px] w-4/5 rounded-full bg-gradient-to-r from-white/0 via-white/55 to-white/0" />
        <span className="mt-1 text-[10px] font-bold uppercase tracking-[0.3em] text-white/60">Screen</span>
      </div>
    </div>
  );
  const zoneNameFor = (zone) => zone && (showAvailability?.sections?.find((section) => section.label &&
    (section.label.startsWith(zone) || zone.startsWith(section.label)))?.label || zone);

  const zoomBy = (delta) => {
    setPopup(null);
    setZoom((value) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((value + delta) * 100) / 100)));
  };

  // Keep the info card glued to its seat: content coordinates, so panning and
  // zooming move it along; flips below the seat when the space above is not
  // visible (measured against the scroll viewport, not just content offset).
  useEffect(() => {
    if (!popup) { setPopupPos(null); return; }
    const scroller = scrollerRef.current;
    const seat = scroller?.querySelector(`[data-seat-key="${popup.rowIndex}:${popup.column}"]`);
    if (!scroller || !seat) { setPopupPos(null); return; }
    const compute = () => {
      const seatTop = seat.offsetTop;
      const seatH = seat.offsetHeight;
      const visibleTop = seatTop - scroller.scrollTop;
      const flip = visibleTop < POPUP_HEIGHT + 16;
      let top = flip ? seatTop + seatH + 8 : seatTop - 8 - POPUP_HEIGHT;
      // Never let the card leave the visible part of the scroller.
      const minTop = scroller.scrollTop + 8;
      const maxTop = scroller.scrollTop + scroller.clientHeight - POPUP_HEIGHT - 8;
      top = Math.min(Math.max(top, minTop), Math.max(minTop, maxTop));
      const centre = seat.offsetLeft + seat.offsetWidth / 2;
      const min = scroller.scrollLeft + POPUP_HALF;
      const max = scroller.scrollLeft + scroller.clientWidth - POPUP_HALF;
      const left = Math.max(Math.min(centre, Math.max(min, max)), min);
      setPopupPos((previous) => previous && previous.left === left && previous.top === top && previous.flip === flip
        ? previous : { left, top, flip });
    };
    compute();
    scroller.addEventListener('scroll', compute, { passive: true });
    return () => scroller.removeEventListener('scroll', compute);
  }, [popup, zoom, rowIndex, rows.length, layout]);

  // Drag-to-pan (mouse + one finger) and pinch-to-zoom (two fingers).
  // touch-action: none gives us manual control of touch gestures.
  const onPointerDown = (event) => {
    if (event.pointerType !== 'touch' && event.button !== 0) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    suppressClick.current = false;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size === 2) {
      // Second finger: swap dragging for a pinch gesture.
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: zoomRef.current };
      suppressClick.current = true;
      dragRef.current = null;
      setDragging(false);
      setPopup(null);
      setHint(false);
      return;
    }
    if (pointersRef.current.size > 2) return;
    dragRef.current = {
      x: event.clientX, y: event.clientY,
      left: scroller.scrollLeft, top: scroller.scrollTop, moved: false,
      pointerId: event.pointerId, target: event.currentTarget,
    };
  };
  const onPointerMove = (event) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const next = pinch.zoom * (distance / pinch.distance);
      setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next * 100) / 100)));
      return;
    }
    const drag = dragRef.current;
    const scroller = scrollerRef.current;
    if (!drag || !scroller || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      // Capture only after the threshold so a plain click still lands on the seat.
      try { drag.target?.setPointerCapture?.(drag.pointerId); } catch { /* synthetic/legacy pointers */ }
      drag.moved = true;
      setDragging(true);
      setHint(false);
      setPopup(null);
    }
    scroller.scrollLeft = drag.left - dx;
    scroller.scrollTop = drag.top - dy;
  };
  const onPointerEnd = (event) => {
    pointersRef.current.delete(event.pointerId);
    if (pinchRef.current) {
      // Pinch finished (or dropped to one finger): swallow the trailing tap.
      if (pointersRef.current.size < 2) pinchRef.current = null;
      suppressClick.current = true;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      try { drag.target?.releasePointerCapture?.(drag.pointerId); } catch { /* already released */ }
      // Keep the flag set: it is cleared by the seat click below or on the next
      // pointerdown, never by a timer that could beat the click event.
      suppressClick.current = true;
    }
    dragRef.current = null;
    setDragging(false);
  };

  // Trackpad pinch arrives as ctrl+wheel; React's root wheel listener is
  // passive, so listen natively to be able to preventDefault the page zoom.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || rows.length === 0) return undefined;
    const onWheel = (event) => {
      setHint(false);
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
      setPopup(null);
      setZoom((value) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * factor * 100) / 100)));
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [rows.length]);

  const toggleSeat = (rowIndex_, column, row, seat) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (seat.status !== 'available' && !layoutOnly) {
      // Sold/unverified seats can't be chosen — still show their details card.
      setPopup({ rowIndex: rowIndex_, column });
      setHint(false);
      return;
    }
    const chosen = selected?.rowIndex === rowIndex_ && selected.column === column;
    if (chosen) { setSelected(null); setPopup(null); return; }
    const next = { rowIndex: rowIndex_, column, row: row.label, seat: seat.label, section: seat.section, price: seat.price };
    setSelected(next);
    setPopup(next);
    setHint(false);
  };

  return (
    <dialog ref={dialogRef} onCancel={onClose}
      aria-labelledby="seat-viewer-heading"
      className="m-auto max-h-[90dvh] w-[min(94vw,50rem)] overflow-auto rounded-2xl border border-white/15 bg-[#15151c] p-4 text-white backdrop:bg-black/75 sm:p-5">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }}>
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="seat-viewer-heading" className="truncate text-lg font-bold leading-tight sm:text-xl">{show.theatre}</h2>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
              {[show.date, show.time, show.platformLabel].filter(Boolean).map((item) => (
                <span key={item} className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-white/60">{item}</span>
              ))}
            </div>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Close seat map" className="shrink-0 rounded-lg border border-white/15 p-2"><X size={18} /></button>
        </header>

        {layout === null && (
          <div role="status" aria-label="Loading seat map" className="mt-5 animate-pulse space-y-3">
            <div className="h-3 w-40 rounded-full bg-white/10" />
            <div className="h-2.5 w-56 rounded-full bg-white/[0.06]" />
            <div className="grid gap-2.5 rounded-xl border border-white/10 bg-black/25 p-3">
              {[90, 74, 58].map((width, index) => (
                <div key={index} className="flex items-center gap-1.5">
                  <div className="h-5 w-8 rounded-md bg-white/[0.07]" />
                  <div className="h-5 rounded-md bg-white/10" style={{ width: width + '%' }} />
                </div>
              ))}
            </div>
            <p className="text-xs text-white/45">Checking seat availability…</p>
          </div>
        )}
        {layout === false && <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4">
          <h3 className="font-semibold">Seat map unavailable</h3>
          <p className="mt-1 text-sm text-white/65">Open the booking platform to see current availability.</p>
        </div>}
        {summary && <section className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
          <h3 className="font-semibold">Seat availability preview</h3>
          <p className="mt-1 text-sm text-white/75">{summary.available} of {summary.total} seats available</p>
          {summary.seats?.length > 0 && <p className="mt-1 text-sm text-emerald-300">
            Suggested seats {summary.seats.join(', ')}
          </p>}
          {summary.preview?.length > 0 && <SeatPreview summary={summary}
            className="mx-auto mt-3 h-auto w-full max-w-sm rounded-xl bg-black/25" label="Seat availability preview" />}
          <p className="mt-1 text-sm text-white/65">Open the booking platform for the interactive seat map.</p>
        </section>}

        {rows.length > 0 && <>
          {/* Compact status bar */}
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-white/80">
              <span className="h-2 w-2 rounded-full bg-[#43c085]" aria-hidden="true" />
              {showAvailability ? `${showAvailability.available} of ${showAvailability.total} free`
                : layoutOnly ? `${allSeats.length} mapped · unverified`
                : `${availableCount} of ${allSeats.length} free`}
            </span>
            {showAvailability?.sections.map((section, index) => (
              <span key={index} className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/65">
                <b className="font-bold text-white/90">{section.label}</b> {section.available}/{section.total}
                {section.price != null && <span className="ml-1 tabular-nums text-white/50">{seatPrice.format(section.price)}</span>}
              </span>
            ))}
          </div>

          {/* Toolbar: filters left, zoom right */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!layoutOnly && (
              <label className="flex items-center gap-1.5 text-[11px] text-white/60">
                Group
                <select aria-label="Seats together" className="glass-input rounded-lg px-2 py-1.5 text-xs" value={partySize}
                  onChange={(event) => setPartySize(Number(event.target.value))}>
                  {[1, 2, 3, 4, 5, 6].map((size) => <option key={size}>{size}</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-1.5 text-[11px] text-white/60">
              Rows
              <select aria-label="View row" className="glass-input rounded-lg px-2 py-1.5 text-xs" value={rowIndex}
                onChange={(event) => { setRowIndex(Number(event.target.value)); setPopup(null); }}>
                <option value={-1}>All</option>
                {rows.map((row, index) => <option key={index} value={index}>{row.label}</option>)}
              </select>
            </label>

            <div className="ml-auto flex items-center gap-0.5 rounded-lg border border-white/15 bg-white/5 px-1 py-1"
              role="group" aria-label="Seat map zoom">
              <button type="button" aria-label="Zoom out" onClick={() => zoomBy(-ZOOM_STEP)}
                className="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
                <Minus size={14} />
              </button>
              <button type="button" title="Reset zoom" onClick={() => { setPopup(null); setZoom(1); }}
                className="w-11 text-center text-[11px] font-bold tabular-nums text-white/75 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
                {Math.round(zoom * 100)}%
              </button>
              <button type="button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}
                className="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
                <Plus size={14} />
              </button>
            </div>
          </div>

          {!layoutOnly && (
            <p className="mt-3 rounded-lg bg-[#2d2210] px-3 py-2 text-xs text-[#f6bd5e]">
              {recommended
                ? `Suggested: row ${rows[recommended.rowIndex].label}, ${recommended.seats.map((seat) => seat.label).join(', ')}`
                : 'No available seats together matched your group size.'}
            </p>
          )}

          <AnimatePresence>
            {hint && (
              <motion.p key="hint" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-white/45">
                <Move size={12} /> Drag the map to explore · pinch to zoom · hover a seat for details
              </motion.p>
            )}
          </AnimatePresence>

          <div className="relative mt-3">
            <div ref={scrollerRef}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
              onPointerLeave={onPointerEnd}
              onWheel={() => setHint(false)}
              aria-label="Seat map"
              className={'relative max-h-[50vh] select-none overflow-auto rounded-xl border border-white/10 bg-black/25 p-3 no-scrollbar [touch-action:none] ' +
                (dragging ? 'cursor-grabbing' : 'cursor-grab')}>
              <div className="min-w-max">
                {renderOrder.map((actual, position) => {
                  const row = rows[actual];
                  // Price-zone divider: render — ₹price SECTION — above the first row of each zone
                  const zone = row.seats[0]?.section;
                  const prevZone = actual > 0 ? rows[actual - 1]?.seats[0]?.section : undefined;
                  const zonePrice = row.seats.find((seat) => Number.isFinite(seat.price))?.price;
                  const newZone = zone && zone !== prevZone;
                  // AreaDesc may be a short code ("EL") — expand it to the section name ("ELITE")
                  const zoneName = zoneNameFor(zone);
                  return <Fragment key={actual}>
                    {newZone && <div className="my-2 flex items-center gap-3" aria-label={`${zoneName} section`}>
                      <span className="h-px max-w-[120px] flex-1 bg-[#2b2b2b]" />
                      <span className="whitespace-nowrap text-[12px] font-semibold tracking-wide text-[#a3a3a3]">
                        <b className="font-extrabold text-[#f2f2f2]">{Number.isFinite(zonePrice) ? seatPrice.format(zonePrice) : ''}</b>
                        <span className="ml-1.5 uppercase">{zoneName}</span>
                      </span>
                      <span className="h-px max-w-[120px] flex-1 bg-[#2b2b2b]" />
                    </div>}
                  <div className={'grid items-center gap-1 ' +
                    (position > 0 && row.gap_before ? 'mt-4' : position > 0 ? 'mt-1' : '')}
                    style={{ gridTemplateColumns: labelPx + 'px repeat(' + columns + ', ' + seatPx + 'px)' }}>
                    <span className="whitespace-nowrap pr-2 text-right text-[11px] font-semibold text-white/70">{row.label}</span>
                    {row.seats.map((seat) => {
                      const suggested = recommended?.rowIndex === actual && recommended.seats.some((item) => item.column === seat.column);
                      const chosen = selected?.rowIndex === actual && selected.column === seat.column;
                      const details = [`Row ${row.label}, seat ${seat.label}`, seat.section,
                        Number.isFinite(seat.price) ? seatPrice.format(seat.price) : null, seat.status].filter(Boolean).join(', ');
                      const poor = seat.status !== 'available';
                      return <button key={seat.column} type="button" aria-disabled={poor || undefined}
                        aria-label={details} aria-pressed={chosen}
                        data-seat-key={actual + ':' + seat.column}
                        style={{ gridColumn: seat.column + 1, height: seatPx, fontSize: zoom < 0.85 ? 9 : 10 }}
                        onClick={() => toggleSeat(actual, seat.column, row, seat)}
                        onPointerEnter={(event) => {
                          if (event.pointerType !== 'mouse' || dragging) return;
                          // A drag's trailing click has already fired by the time
                          // the pointer enters a new seat — drop the stale flag.
                          suppressClick.current = false;
                          setPopup({ rowIndex: actual, column: seat.column });
                        }}
                        onPointerLeave={(event) => {
                          if (event.pointerType !== 'mouse') return;
                          // Hand the card back to the selected seat, or clear it.
                          setPopup(selected && selected.rowIndex === actual && selected.column === seat.column ? selected : null);
                        }}
                        className={'overflow-hidden rounded-lg border-[1.5px] font-semibold motion-safe:transition-all motion-safe:duration-150 ' +
                          (poor ? 'cursor-not-allowed ' : '') +
                          // Exact seats.movie dark-theme palette
                          (chosen ? 'border-[#ff5a4e] bg-[#ff5a4e] text-white shadow-[0_6px_16px_-6px_#ff5a4e73]' :
                            suggested ? 'border-[#f4a62a] bg-[#2d2210] text-[#f6bd5e]' :
                            seat.status === 'available' ? 'border-[#43c085] bg-[#181818] text-[#43c085] hover:bg-[#10281c]' :
                            seat.status === 'unavailable' ? 'border-[#1f1f1f] bg-[#1f1f1f] text-[#555555]' :
                            'border-[#2b2b2b] bg-[#181818] text-[#8c8c8c]')}>
                        {seat.label}
                      </button>;
                    })}
                  </div>
                  </Fragment>;
                })}
                {screen}
              </div>

              {/* Seat info card — anchored to the seat, unique compact style */}
              <AnimatePresence>
                {popup && popupPos && (() => {
                  const row = rows[popup.rowIndex];
                  const seat = row?.seats.find((item) => item.column === popup.column);
                  if (!row || !seat) return null;
                  const metrics = seatMetrics(rows.length, columns, true, displayIndex(popup.rowIndex), popup.column);
                  const zoneName = zoneNameFor(seat.section);
                  const shortRow = String(row.label).split('·').pop().trim();
                  return <motion.div key={'pop:' + popup.rowIndex + ':' + popup.column} role="status"
                    initial={{ opacity: 0, scale: 0.94, y: popupPos.flip ? -6 : 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                    className="pointer-events-none absolute z-20"
                    style={{ left: popupPos.left, top: popupPos.top, width: POPUP_HALF * 2, marginLeft: -POPUP_HALF }}>
                    <div className="rounded-2xl border border-white/15 bg-[#17171f]/97 p-3 shadow-[0_18px_44px_-18px_rgba(0,0,0,0.9)] backdrop-blur-sm">
                      <div className="flex items-center gap-3">
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-[#ff5a4e] bg-[#ff5a4e]/10 text-sm font-black tabular-nums text-[#ff5a4e]">
                          {seat.label}
                        </span>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-bold leading-tight text-white">
                            <span className="truncate">{shortRow}{seat.label} ·{' '}
                              <span className={seat.status === 'available' ? 'text-[#43c085]' : 'text-[#8c8c8c]'}>{metrics.quality}</span>
                            </span>
                            {seat.status === 'unavailable' && <span className="shrink-0 rounded border border-white/15 bg-white/5 px-1 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#8c8c8c]">Sold</span>}
                            {seat.status === 'unknown' && <span className="shrink-0 rounded border border-white/15 bg-white/5 px-1 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#8c8c8c]">Unverified</span>}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-white/60">
                            {zoneName || seat.section}
                            {Number.isFinite(seat.price) && <span className="ml-1 font-semibold text-white/85">{seatPrice.format(seat.price)}</span>}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-1 border-t border-white/10 pt-2 text-center">
                        <div>
                          <p className="text-sm font-bold tabular-nums text-white">≈{metrics.distance}m</p>
                          <p className="text-[10px] text-white/45">to screen</p>
                        </div>
                        <div className="border-x border-white/10">
                          <p className="text-sm font-bold tabular-nums text-white">{metrics.viewAngle}°</p>
                          <p className="text-[10px] text-white/45">view angle</p>
                        </div>
                        <div>
                          <p className="text-sm font-bold tabular-nums text-white">{metrics.offAngle}°</p>
                          <p className="text-[10px] text-white/45">off-centre</p>
                        </div>
                      </div>
                    </div>
                  </motion.div>;
                })()}
              </AnimatePresence>
            </div>
          </div>

          {selected && <p role="status" className="mt-2 text-xs text-white/70">
            {[`Row ${selected.row} · seat ${selected.seat}`, selected.section,
              Number.isFinite(selected.price) ? seatPrice.format(selected.price) : null].filter(Boolean).join(' · ')}
          </p>}

          <p className="mt-2 text-[11px] text-white/55">
            {layoutOnly ? 'Open the booking platform to check individual seats.' :
              'Green free · Amber suggested · Coral chosen · Grey sold · Dark unverified.'} Hover a seat for view details, click to choose.
          </p>
          <p className="mt-1 text-[11px] text-white/40">
            Updated {new Date(layout.snapshot_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.
            {layout.source === 'seats.movie' ? ' Seat data via seats.movie.' : ''}
            {refreshFailed ? ' Refresh failed. Showing the last successful update.' : ' Availability can change before booking.'}
          </p>
        </>}
      </motion.div>

      <div className="mt-5 flex flex-wrap gap-2">
        <button className="btn-outline px-3 py-2 text-sm" type="button" disabled={layout === null} onClick={() => {
          setSelected(null);
          setPopup(null);
          setRowIndex(-1);
          setZoom(1);
          setRevision((value) => value + 1);
        }}><RefreshCw size={15} /> Refresh seats</button>
        {bookingUrl && <a href={bookingUrl} target="_blank" rel="noopener noreferrer" className="btn-primary px-4 py-2.5 text-sm">
          Open {show.platformLabel} <ExternalLink size={15} />
        </a>}
      </div>
    </dialog>
  );
}
