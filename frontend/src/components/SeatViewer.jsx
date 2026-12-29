import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, Fragment } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Box, ExternalLink, Minus, Plus, RefreshCw, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import { seatMapColumnCount, seatMapRows, seatMapScreenBounds, seatMapScreenSpan, seatName, seatRowDepths, shortRow } from '../seatMapGeometry';
import { bookMyShowSeatUrl, mappedSeatCounts, seatMapAge, seatPricesForShow, showtimeKey, ticketPriceBands, todayISO } from '../showtimeFilters';
import { GOOD_VIEW_SCORE, hallView, scoreFromCost, viewScore } from '../viewScore';
import SeatAlertButton from './SeatAlertButton';
import SeatPreview from './SeatPreview';
import './theatre-view.css';

const TheatreView = lazy(() => import('./TheatreView'));

const seatPrice = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger' });
const districtRefreshInterval = 30_000;
const ZOOM_MIN = 0.7;
const ZOOM_MAX = 1.4;
const ZOOM_STEP = 0.1;
const POPUP_HEIGHT = 124;
const POPUP_WIDTH = 256;
const seatLegend = [
  { id: 'best', label: 'Best seats', style: 'border-orange-400 bg-orange-950/40 text-orange-200' },
  { id: 'available', label: 'Available', style: 'border-green-400 bg-green-500/20 text-green-200' },
  { id: 'occupied', label: 'Occupied', style: 'border-white/10 bg-white/5 text-white/45' },
  { id: 'selected', label: 'Selected', style: 'border-orange-300 bg-orange-400 text-orange-950' },
];

function SeatMapLoading({ theatre, immersive = false }) {
  return <div role="status" aria-label={'Loading seat map for ' + theatre}
    className={'mt-5 rounded-2xl border border-white/10 bg-black/20 p-4 sm:p-5 ' + (immersive ? 'min-h-[45vh]' : '')}>
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent-400/30 bg-accent-500/10">
        <RefreshCw size={19} aria-hidden="true" className="animate-spin text-accent-300 motion-reduce:animate-none" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-white/90">Fetching live seats</p>
        <p className="truncate text-xs text-white/55">Preparing the map for {theatre}</p>
      </div>
      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent-300 motion-reduce:animate-none" aria-hidden="true" />
    </div>
    <div aria-hidden="true" className="mt-5 space-y-2.5 rounded-xl border border-white/10 bg-[#0c0c10] p-3 sm:p-4">
      <div className="mx-auto mb-4 h-1.5 w-2/5 rounded-full bg-accent-400/30" />
      {[0, 1, 2, 3, 4].map((row) => <div key={row} className="flex items-center justify-center gap-1.5">
        <span className="mr-1 h-3 w-5 rounded bg-white/[0.07]" />
        {Array.from({ length: row === 0 || row === 4 ? 10 : 14 }, (_, seat) =>
          <span key={seat} className="h-4 w-4 shrink-0 animate-pulse rounded-[4px] border border-white/10 bg-white/[0.07] motion-reduce:animate-none sm:h-5 sm:w-5"
            style={{ animationDelay: `${(row * 7 + seat) * 35}ms` }} />)}
      </div>)}
    </div>
    <p className="mt-3 text-center text-xs text-white/45">Seat data can take a moment to arrive.</p>
  </div>;
}

/** Rough sightline maths for the seat popup: metres and degrees. */
function seatMetrics(rowsFromScreen, columns, column) {
  const distance = rowsFromScreen * 0.95 + 2.5;
  const seatWidth = 0.62;
  const lateral = (column - (columns + 1) / 2) * seatWidth;
  const hallHalf = (columns * seatWidth) / 2;
  const viewAngle = Math.round(2 * Math.atan(hallHalf / Math.max(distance, 2)) * 180 / Math.PI);
  const offAngle = Math.round(Math.atan(Math.abs(lateral) / Math.max(distance, 2)) * 180 / Math.PI);
  return { distance: Math.round(distance), viewAngle, offAngle };
}

export function showDateLabel(date) {
  if (!date) return null;
  if (date === todayISO()) return 'Today';
  const day = new Date(date + 'T00:00:00+05:30');
  return Number.isFinite(day.getTime())
    ? day.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : date;
}

export default function SeatViewer({ show, movie, onClose, initialSeat = null, initialLayout, initialPartySize = 2, initial3D = false, preferences }) {
  const dialogRef = useRef(null);
  const scrollerRef = useRef(null);
  const zoomAnchorRef = useRef(null);
  const dragRef = useRef(null);
  const suppressClick = useRef(false);
  const [partySize, setPartySize] = useState(initialPartySize);
  const [rowIndex, setRowIndex] = useState(-1);
  const [selected, setSelected] = useState(initialSeat?.selectedForMap === false ? null : initialSeat);
  const [inspected, setInspected] = useState(initialSeat);
  const [showTheatre, setShowTheatre] = useState(initial3D);
  const modeButton = useRef(null);
  const backButton = useRef(null);
  const [highlight, setHighlight] = useState(null);
  const [popup, setPopup] = useState(null); // seat whose info card is open
  const [popupPos, setPopupPos] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(null);
  const [jumpRow, setJumpRow] = useState(null);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const [revision, setRevision] = useState(0);
  const requestKey = JSON.stringify([showtimeKey(show), show.platform === 'district' ? null : revision,
    initialPartySize, preferences?.centreOnly, preferences?.skipFront]);
  const [snapshot, setSnapshot] = useState(() => initialLayout ? { key: requestKey, layout: initialLayout } : null);
  const layout = snapshot?.key === requestKey ? snapshot.layout : null;
  const refreshFailed = snapshot?.key === requestKey && (snapshot.refreshFailed || Boolean(layout?.stale));
  const bmsBookingUrl = bookMyShowSeatUrl(show);
  const bookingUrl = bmsBookingUrl || show.url;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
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
        // A failed refresh can still display the previous map for this request.
      }
      if (controller.signal.aborted) return;
      setSnapshot((previous) => {
        const lastLayout = previous?.key === requestKey && previous.layout;
        const keepMap = lastLayout?.rows?.length && !result?.rows?.length;
        return {
          key: requestKey,
          layout: keepMap ? lastLayout : result || lastLayout || false,
          refreshFailed: Boolean(keepMap || (!result && lastLayout)),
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

  const rows = useMemo(() => {
    const priceFor = seatPricesForShow(show, layout);
    return seatMapRows(layout?.rows).map((row) => ({
      ...row, seats: row.seats.map((seat) => ({ ...seat, price: priceFor(seat) })),
    }));
  }, [layout, show]);
  const depths = seatRowDepths(rows, layout?.screen_side);
  const summary = rows.length === 0 ? layout?.summary : null;
  const dataScreenAtBottom = layout?.screen_side === 'bottom';
  const recommended = rows.length ? recommendSeats(rows, partySize, { ...preferences, screenSide: layout.screen_side }) : null;
  const allSeats = rows.flatMap((row) => row.seats);
  const showAvailability = layout?.availability;
  const layoutOnly = allSeats.length > 0 && allSeats.every((seat) => seat.status === 'unknown');
  const mapped = mappedSeatCounts(allSeats);
  const priceBands = ticketPriceBands(show, rows.length ? { ...layout, rows } : layout);
  const columns = seatMapColumnCount(rows);
  const hall = useMemo(() => hallView(rows, layout?.screen_side), [rows, layout?.screen_side]);
  // What the bottom bar describes: the seat tapped, or else the suggested group.
  const picked = selected ? {
    label: seatName(selected.row, selected.seat), price: selected.price,
    view: rows[selected.rowIndex] && viewScore(hall, selected.rowIndex, selected.column),
  } : recommended && !layoutOnly ? {
    label: (recommended.seats.length > 2 ? [recommended.seats[0], recommended.seats.at(-1)] : recommended.seats)
      .map((seat) => seatName(rows[recommended.rowIndex].label, seat.label)).join(recommended.seats.length > 2 ? '–' : ', '),
    price: recommended.seats.every((seat) => Number.isFinite(seat.price)) ? recommended.seats.reduce((sum, seat) => sum + seat.price, 0) : null,
    view: viewScore(hall, recommended.rowIndex, (recommended.seats[0].column + recommended.seats.at(-1).column) / 2),
  } : null;
  const wantsSeatAlert = rows.length > 0 && !layoutOnly && (!recommended || scoreFromCost(recommended.score) < GOOD_VIEW_SCORE);

  // Zoom drives the seat cell size; the row-label column tracks the widest label
  // so codes like "EL · A" never wrap onto two lines.
  const maxLabelLen = rows.reduce((max, row) => Math.max(max, shortRow(row.label).length), 1);
  const labelPx = fitWidth ? 29 : Math.max(36, Math.round(maxLabelLen * 7 * Math.min(zoom, 1.2) + 16));
  const gap = fitWidth ? 1 : 4;
  const seatPx = fitWidth ? Math.max(1, Math.min(28, (fitWidth - labelPx - columns * gap) / Math.max(1, columns)))
    : Math.max(18, Math.round(28 * zoom));
  const gridStyle = {
    gridTemplateColumns: labelPx + 'px repeat(' + Math.max(1, columns) + ', ' + seatPx + 'px)',
    columnGap: gap,
  };
  const { first: screenFirst, last: screenLast } = seatMapScreenBounds(rows);

  // The screen line is always drawn at the bottom, so rows render in display
  // order — front row last, sitting right above the line.
  const visibleIdx = rowIndex === -1 ? rows.map((_, index) => index) : [rowIndex];
  const renderOrder = dataScreenAtBottom ? visibleIdx : [...visibleIdx].reverse();
  const screen = (
    <div className="mt-4 mb-1 grid gap-1"
      style={gridStyle}>
      <span aria-hidden="true" />
      <div className="flex flex-col items-center py-2" style={{ gridColumn: `${screenFirst + 1} / ${screenLast + 2}` }}>
        <div aria-hidden="true" style={{ width: `${seatMapScreenSpan * 100}%` }}
          className="h-5 rounded-[50%] border-b-4 border-accent-400 bg-gradient-to-t from-accent-500/25 to-transparent" />
        <span className="mt-2 text-[10px] font-bold uppercase tracking-[0.25em] text-accent-200">Screen this way</span>
      </div>
    </div>
  );
  const zoneNameFor = (zone) => zone && (showAvailability?.sections?.find((section) => section.label &&
    (section.label.startsWith(zone) || zone.startsWith(section.label)))?.label || zone);

  const zoomBy = (delta) => applyZoom(zoomRef.current + delta);

  function captureAnchor(clientX, clientY) {
    const scroller = scrollerRef.current;
    if (!scroller) return null;
    const rect = scroller.getBoundingClientRect();
    const x = clientX ?? rect.left + scroller.clientWidth / 2;
    const y = clientY ?? rect.top + scroller.clientHeight / 2;
    const hit = document.elementFromPoint(x, y)?.closest('[data-seat-key]');
    const seat = hit && scroller.contains(hit) ? hit : null;
    const bounds = seat?.getBoundingClientRect();
    return {
      seat,
      seatX: bounds ? (x - bounds.left) / bounds.width : 0,
      seatY: bounds ? (y - bounds.top) / bounds.height : 0,
      x: (scroller.scrollLeft + x - rect.left) / scroller.scrollWidth,
      y: (scroller.scrollTop + y - rect.top) / scroller.scrollHeight,
      clientX: x, clientY: y,
    };
  }

  function applyZoom(value, anchor = captureAnchor(), clientX = anchor?.clientX, clientY = anchor?.clientY) {
    setFitWidth(null);
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
    if (next === zoomRef.current) return;
    zoomAnchorRef.current = anchor && { ...anchor, clientX, clientY };
    zoomRef.current = next;
    setPopup(null);
    setZoom(next);
  }

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!fitWidth || !scroller) return;
    const fit = () => setFitWidth(scroller.clientWidth - 24);
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    scroller.scrollLeft = 0;
    return () => observer.disconnect();
  }, [Boolean(fitWidth), showTheatre]);

  useLayoutEffect(() => {
    if (!jumpRow) return;
    const scroller = scrollerRef.current;
    const seats = [jumpRow.seats[0], jumpRow.seats.at(-1)].map(({ column }) =>
      scroller?.querySelector(`[data-seat-key="${jumpRow.rowIndex}:${column}"]`)?.getBoundingClientRect());
    if (scroller && seats.every(Boolean)) {
      const bounds = scroller.getBoundingClientRect();
      scroller.scrollLeft += (seats[0].left + seats[1].right - bounds.left - bounds.right) / 2;
      scroller.scrollTop += (seats[0].top + seats[0].bottom - bounds.top - bounds.bottom) / 2;
    }
    setJumpRow(null);
  }, [jumpRow]);

  // Open on the suggested seats, not the corner of the hall.
  useLayoutEffect(() => { if (layout && recommended) setJumpRow(recommended); }, [Boolean(layout), partySize]);

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const scroller = scrollerRef.current;
    zoomAnchorRef.current = null;
    if (!anchor || !scroller) return;
    const bounds = anchor.seat?.isConnected && anchor.seat.getBoundingClientRect();
    if (bounds) {
      scroller.scrollLeft += bounds.left + anchor.seatX * bounds.width - anchor.clientX;
      scroller.scrollTop += bounds.top + anchor.seatY * bounds.height - anchor.clientY;
    } else {
      const rect = scroller.getBoundingClientRect();
      scroller.scrollLeft = anchor.x * scroller.scrollWidth - (anchor.clientX - rect.left);
      scroller.scrollTop = anchor.y * scroller.scrollHeight - (anchor.clientY - rect.top);
    }
  }, [zoom]);

  // Use viewport coordinates so the dialog can draw the tooltip outside the scrolling grid.
  useLayoutEffect(() => {
    if (!popup || showTheatre) { setPopupPos(null); return; }
    const scroller = scrollerRef.current;
    const dialog = dialogRef.current;
    const seat = scroller?.querySelector(`[data-seat-key="${popup.rowIndex}:${popup.column}"]`);
    if (!dialog || !scroller || !seat) { setPopupPos(null); return; }
    const compute = () => {
      const anchor = seat.getBoundingClientRect();
      const grid = scroller.getBoundingClientRect();
      const bounds = dialog.getBoundingClientRect();
      if (anchor.right < grid.left || anchor.left > grid.right
        || anchor.bottom < Math.max(grid.top, bounds.top) || anchor.top > Math.min(grid.bottom, bounds.bottom)) {
        setPopupPos(null);
        return;
      }
      const minTop = bounds.top + 8;
      const maxTop = bounds.bottom - POPUP_HEIGHT - 8;
      const flip = anchor.top - POPUP_HEIGHT - 8 < minTop;
      let top = flip ? anchor.bottom + 8 : anchor.top - POPUP_HEIGHT - 8;
      top = Math.min(Math.max(top, minTop), Math.max(minTop, maxTop));
      const centre = anchor.left + anchor.width / 2;
      const width = Math.min(POPUP_WIDTH, bounds.width - 16);
      const min = bounds.left + 8;
      const max = bounds.right - width - 8;
      const left = Math.max(Math.min(centre - width / 2, max), min);
      setPopupPos((previous) => previous && previous.left === left && previous.top === top
        && previous.width === width && previous.flip === flip ? previous : { left, top, width, flip });
    };
    compute();
    scroller.addEventListener('scroll', compute, { passive: true });
    dialog.addEventListener('scroll', compute, { passive: true });
    window.addEventListener('resize', compute);
    return () => {
      scroller.removeEventListener('scroll', compute);
      dialog.removeEventListener('scroll', compute);
      window.removeEventListener('resize', compute);
    };
  }, [popup, zoom, rowIndex, rows.length, layout, showTheatre]);

  // Mouse drag stays manual. One-finger scrolling uses the browser's native pan.
  const onPointerDown = (event) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    suppressClick.current = false;
    dragRef.current = {
      x: event.clientX, y: event.clientY,
      left: scroller.scrollLeft, top: scroller.scrollTop, moved: false,
      pointerId: event.pointerId, target: event.currentTarget,
    };
  };
  const onPointerMove = (event) => {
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
      setPopup(null);
    }
    scroller.scrollLeft = drag.left - dx;
    scroller.scrollTop = drag.top - dy;
  };
  const onPointerEnd = (event) => {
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

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !rows.length) return;
    let pinch = null;
    let frame = 0;
    const gesture = ({ touches }) => {
      const [a, b] = touches;
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        distance: Math.max(12, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      };
    };
    const start = (event) => {
      if (event.touches.length === 1) {
        suppressClick.current = false;
        return;
      }
      if (event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const { x, y, distance } = gesture(event);
      pinch = { distance, zoom: zoomRef.current, anchor: captureAnchor(x, y) };
      scroller.addEventListener('touchmove', move, { passive: false });
      suppressClick.current = true;
      setPopup(null);
    };
    const move = (event) => {
      if (event.touches.length !== 2 || !pinch) return;
      if (event.cancelable) event.preventDefault();
      const { x, y, distance } = gesture(event);
      const { zoom, distance: original, anchor } = pinch;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => applyZoom(zoom * Math.pow(distance / original, 0.75), anchor, x, y));
    };
    const end = (event) => {
      if (event.touches.length >= 2) return;
      pinch = null;
      scroller.removeEventListener('touchmove', move);
    };
    scroller.addEventListener('touchstart', start, { passive: false });
    scroller.addEventListener('touchend', end, { passive: true });
    scroller.addEventListener('touchcancel', end, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('touchstart', start);
      scroller.removeEventListener('touchmove', move);
      scroller.removeEventListener('touchend', end);
      scroller.removeEventListener('touchcancel', end);
    };
  }, [rows.length]);

  // Trackpad pinch arrives as ctrl+wheel; React's root wheel listener is
  // passive, so listen natively to be able to preventDefault the page zoom.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || rows.length === 0) return undefined;
    const onWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.05 : 1 / 1.05;
      applyZoom(zoomRef.current * factor, captureAnchor(event.clientX, event.clientY));
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [rows.length]);

  const toggleSeat = (rowIndex_, column, row, seat) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const selectedForMap = seat.status === 'available' || layoutOnly;
    const chosen = selected?.rowIndex === rowIndex_ && selected.column === column;
    const next = { rowIndex: rowIndex_, column, row: row.label, seat: seat.label,
      section: seat.section, price: seat.price, selectedForMap };
    if (selectedForMap && chosen) {
      setSelected(null);
      setInspected(null);
      setPopup(null);
      return;
    }
    if (selectedForMap) setSelected(next);
    setInspected(next);
    setPopup(next);
  };

  function backToMap() {
    setShowTheatre(false);
    requestAnimationFrame(() => modeButton.current?.focus({ preventScroll: true }));
  }

  const inspectTheatreSeat = useCallback((seat) => {
    const selectedForMap = seat.status === 'available';
    const next = { rowIndex: seat.rowIndex, column: seat.column, row: seat.row, seat: seat.label,
      section: seat.section, price: seat.price, selectedForMap };
    setInspected(next);
    setSelected(selectedForMap ? next : null);
  }, []);

  useLayoutEffect(() => {
    if (showTheatre) backButton.current?.focus({ preventScroll: true });
  }, [showTheatre]);

  function refreshSeats() {
    setSelected(null);
    setInspected(null);
    setPopup(null);
    setRowIndex(-1);
    setZoom(1);
    setSnapshot(null);
    setRevision((value) => value + 1);
  }

  return createPortal(
    <dialog ref={dialogRef} onCancel={(event) => {
      if (showTheatre) {
        event.preventDefault();
        backToMap();
      } else onClose();
    }}
      aria-labelledby="seat-viewer-heading"
      className={showTheatre
        ? 'theatre-view-page'
        : 'fixed inset-0 m-auto h-[100dvh] max-h-none w-full max-w-none overflow-auto bg-[#131418] p-4 text-white backdrop:bg-black/75 sm:h-fit sm:max-h-[92dvh] sm:w-[min(94vw,50rem)] sm:rounded-2xl sm:border sm:border-white/15 sm:p-5' + (showTheatre ? '' : ' flex flex-col')}>
      <motion.div className={showTheatre ? 'theatre-dialog-content' : 'flex-1'}
        initial={{ y: 10 }} animate={{ y: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }}>
        <header className={showTheatre ? 'theatre-dialog-header' : 'flex items-start justify-between gap-3'}>
          <div className="min-w-0">
            <h2 id="seat-viewer-heading" className="truncate text-lg font-bold leading-tight sm:text-xl">
              {showTheatre && movie?.title ? movie.title : show.theatre}
            </h2>
            <p className="mt-0.5 truncate text-xs text-white/65">
              {[showTheatre && movie?.title && show.theatre, showDateLabel(show.date), show.time, show.platformLabel,
                layout?.map_source === 'district' && 'Seats from District'].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {showTheatre && <button ref={backButton} type="button" className="theatre-dialog-button" onClick={backToMap}>
              <ArrowLeft size={16} aria-hidden="true" /> 2D map
            </button>}
            <button type="button" autoFocus onClick={showTheatre ? backToMap : onClose}
              aria-label={showTheatre ? 'Close 3D preview' : 'Close seat map'}
              className={showTheatre ? 'theatre-dialog-button' : 'shrink-0 rounded-lg border border-white/15 p-2'}><X size={18} /></button>
          </div>
        </header>

        {showTheatre && rows.length > 0 && <Suspense fallback={<div className="theatre-load-preview" role="status">
          <SeatPreview rows={rows} best={recommended} screenSide={layout?.screen_side}
            label="Selected show seat map while the 3D view loads" className="theatre-load-preview-map" />
          <span className="theatre-load-spinner" aria-hidden="true" />
          <span>Preparing theatre view</span>
        </div>}>
          <TheatreView rows={rows} screenSide={layout?.screen_side} movie={movie} initialSeat={inspected || selected}
            recommended={recommended ?? recommendSeats(rows, 1, { ...preferences, screenSide: layout.screen_side })}
            sectionName={zoneNameFor} onBack={backToMap} onSeatChange={inspectTheatreSeat}
            bookingUrl={bookingUrl} platformLabel={show.platformLabel}
            oldMap={refreshFailed ? seatMapAge(layout) : ''} />
        </Suspense>}
        {showTheatre && rows.length === 0 && (layout === null
          ? <SeatMapLoading theatre={show.theatre} immersive />
          : <div className="mt-5 rounded-xl border border-white/10 bg-white/5 p-4">
          <p role="status" className="text-sm text-white/80">
            3D is unavailable for this show. The booking provider hasn’t returned a full seat map.
          </p>
          {layout !== null && <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-outline px-3 py-2 text-sm" onClick={refreshSeats}>
              <RefreshCw size={15} aria-hidden="true" /> Retry seat map
            </button>
            {bookingUrl && <a href={bookingUrl} target="_blank" rel="noopener noreferrer" className="btn-outline px-3 py-2 text-sm">
              Open {show.platformLabel} <ExternalLink size={15} aria-hidden="true" />
            </a>}
          </div>}
        </div>)}

        <div hidden={showTheatre}>
        {layout === null && <SeatMapLoading theatre={show.theatre} />}
        {layout === false && <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4">
          <h3 className="font-semibold">Seat map unavailable</h3>
          <p className="mt-1 text-sm text-white/65">Open the booking platform to see current availability.</p>
        </div>}
        {summary && <section className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
          <h3 className="font-semibold">Seat availability preview</h3>
          <p className="mt-1 text-sm text-white/75">{summary.available} of {summary.total} seats available</p>
          {summary.seats?.length > 0 && <p className="mt-1 text-sm text-orange-200">
            Suggested seats {summary.seats.join(', ')}
          </p>}
          {summary.preview?.length > 0 && <SeatPreview summary={summary}
            className="mx-auto mt-3 h-auto w-full max-w-sm rounded-xl bg-black/25" label="Seat availability preview" />}
          <p className="mt-1 text-sm text-white/65">Open the booking platform for the interactive seat map.</p>
        </section>}

        {rows.length > 0 && <>
          {layout.map_source === 'district' && <p className="mt-4 text-xs text-white/65">
            We couldn’t load BookMyShow’s seat map, so these seats come from District. Check prices and availability on BookMyShow before you pay.
          </p>}
          <div className="mt-3 flex items-center gap-2">
            {!layoutOnly && (
              <label className="flex items-center gap-1.5 text-xs text-white/70">
                Seats
                <select aria-label="Seats together" className="glass-input h-10 w-[4.25rem] rounded-lg bg-[right_0.6rem_center] py-0 pl-3 pr-6 text-sm" value={partySize}
                  onChange={(event) => { setPartySize(Number(event.target.value)); setSelected(null); setInspected(null); setPopup(null); }}>
                  {[1, 2, 3, 4, 5, 6].map((size) => <option key={size}>{size}</option>)}
                </select>
              </label>
            )}
            {recommended && <button type="button" className="btn-outline h-10 rounded-lg px-3 py-0 text-xs"
              onClick={() => { setFitWidth(null); setRowIndex(-1); setSelected(null); setInspected(null); setJumpRow(recommended); setPopup(null); }}>
              Best seats
            </button>}
            <label className="hidden items-center gap-1.5 text-xs text-white/70 sm:flex">
              Row
              <select aria-label="View row" className="glass-input h-10 rounded-lg bg-[right_0.6rem_center] py-0 pl-3 pr-7 text-sm" value={rowIndex}
                onChange={(event) => { setRowIndex(Number(event.target.value)); setPopup(null); }}>
                <option value={-1}>All</option>
                {rows.map((row, index) => <option key={index} value={index}>{row.label}</option>)}
              </select>
            </label>
            <div className="ml-auto flex items-center rounded-lg border border-white/10 bg-white/5"
              role="group" aria-label="Seat map zoom">
              <button type="button" aria-label="Zoom out" onClick={() => zoomBy(-ZOOM_STEP)}
                className="grid h-10 w-9 place-items-center text-white/70 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
                <Minus size={15} />
              </button>
              <button type="button" aria-pressed={Boolean(fitWidth)}
                onClick={() => (fitWidth ? applyZoom(1) : setFitWidth(scrollerRef.current.clientWidth - 24))}
                className="h-10 px-1.5 text-xs font-bold text-white/80 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
                {fitWidth ? 'Reset' : 'Fit'}
              </button>
              <button type="button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}
                className="grid h-10 w-9 place-items-center text-white/70 hover:text-white focus-visible:outline focus-visible:outline-accent-300">
                <Plus size={15} />
              </button>
            </div>
          </div>

          <div className="relative mt-3">
            <div ref={scrollerRef}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
              onPointerLeave={onPointerEnd}
              aria-label="Seat map"
              className={'relative max-h-[58dvh] select-none sm:max-h-[50vh] overflow-auto overscroll-contain rounded-xl border border-white/10 bg-black/25 p-3 no-scrollbar [touch-action:pan-x_pan-y] ' +
                (dragging ? 'cursor-grabbing' : 'cursor-grab')}>
              <div className="min-w-max">
                {renderOrder.map((actual, position) => {
                  const row = rows[actual];
                  const previous = rows[renderOrder[position - 1]];
                  const zones = [...new Map(row.seats.filter((seat) => seat.section)
                    .map((seat) => [JSON.stringify([seat.section, seat.price]), seat])).values()];
                  const newZones = zones.filter(({ section, price }) =>
                    !previous?.seats.some((seat) => seat.section === section && seat.price === price));
                  return <Fragment key={actual}>
                    {newZones.length > 0 && <div className="my-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-white/75">
                      {newZones.map(({ section, price }) => <span key={JSON.stringify([section, price])}>
                        {zoneNameFor(section)} {Number.isFinite(price) && <b className="ml-1 text-white">{seatPrice.format(price)}</b>}
                      </span>)}
                    </div>}
                  <div className="grid items-center gap-1"
                    style={{
                      ...gridStyle,
                      marginTop: position > 0 ? 4 + (dataScreenAtBottom ? row.gap_before : previous.gap_before) * (seatPx + 4) : 0,
                    }}>
                    <span className="sticky left-0 z-10 self-stretch content-center whitespace-nowrap bg-[#111114] pr-2 text-right text-[11px] font-semibold text-white/70">
                      {shortRow(row.label)}
                    </span>
                    {row.seats.map((seat) => {
                      const suggested = recommended?.rowIndex === actual && recommended.seats.some((item) => item.column === seat.column);
                      const chosen = selected?.rowIndex === actual && selected.column === seat.column;
                      const details = [`Row ${row.label}, seat ${seat.label}`, seat.section,
                        Number.isFinite(seat.price) ? seatPrice.format(seat.price) : null,
                        seat.offSale ? 'not sold online' : seat.status].filter(Boolean).join(', ');
                      const seatType = chosen ? 'selected' : suggested ? 'best'
                        : seat.status === 'unavailable' ? 'occupied' : seat.status;
                      const color = seatLegend.find(({ id }) => id === seatType)?.style
                        || 'border-[#2b2b2b] bg-[#181818] text-[#8c8c8c]';
                      return <button key={seat.column} type="button"
                        aria-label={details} aria-pressed={chosen}
                        data-seat-key={actual + ':' + seat.column}
                        style={{ gridColumn: seat.column + 1, height: fitWidth ? Math.max(8, seatPx) : seatPx,
                          fontSize: fitWidth && seatPx < 14 ? 0 : zoom < 0.85 ? 9 : 10 }}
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
                          setPopup(inspected || selected);
                        }}
                        className={'overflow-hidden rounded-lg border-[1.5px] font-semibold ' + color +
                          (seatType === 'occupied' ? ' line-through decoration-white/40' : '') +
                          (highlight && highlight !== seatType ? ' opacity-30' : '')}>
                        {seat.label}
                      </button>;
                    })}
                  </div>
                  </Fragment>;
                })}
                {screen}
              </div>

                {!showTheatre && popup && popupPos && dialogRef.current && createPortal((() => {
                  const row = rows[popup.rowIndex];
                  const seat = row?.seats.find((item) => item.column === popup.column);
                  if (!row || !seat) return null;
                  const metrics = seatMetrics(depths[popup.rowIndex], columns, popup.column);
                  const view = viewScore(hall, popup.rowIndex, popup.column);
                  const zoneName = zoneNameFor(seat.section);
                  const status = seat.offSale ? 'Not sold online'
                    : { available: 'Available', unavailable: 'Sold', unknown: 'Unverified' }[seat.status];
                  return <div key={`${popup.rowIndex}:${popup.column}`} role="status"
                    className="seat-details-popup pointer-events-none fixed z-20 overflow-hidden rounded-xl border border-white/15 bg-[#17141b] shadow-xl shadow-black/60"
                    style={{ left: popupPos.left, top: popupPos.top, width: popupPos.width,
                      height: POPUP_HEIGHT, '--seat-details-slide': popupPos.flip ? '-5px' : '5px' }}>
                    <div className="flex h-16 items-center justify-between gap-2 px-3">
                      <div className="min-w-0">
                        <p className="truncate text-base font-bold leading-tight text-white">
                          {shortRow(row.label) && `Row ${shortRow(row.label)} · `}Seat {seat.label}
                        </p>
                        <p className="mt-1 truncate text-xs text-white/65">
                          {[zoneName || seat.section, Number.isFinite(seat.price) ? seatPrice.format(seat.price) : null].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      {status && (
                        <div className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-white/75">
                          <span className={`h-1.5 w-1.5 rounded-full ${seat.status === 'available' ? 'bg-green-400' : 'bg-white/45'}`} />
                          {status}
                        </div>
                      )}
                    </div>
                    <div className="border-t border-dashed border-white/15 px-3 py-2">
                      <p className="truncate text-xs font-semibold text-emerald-300"><span className="tabular-nums">{view.score}</span>/100 · {view.quality}</p>
                      <p className="mt-1 truncate text-[11px] tabular-nums text-white/65">
                        {view.reason} · ≈{metrics.distance} m
                      </p>
                    </div>
                  </div>;
                })(), dialogRef.current)}
            </div>
          </div>

          <div aria-label="Highlight seats by status" className="no-scrollbar mt-2 flex gap-1 overflow-x-auto">
            {seatLegend.map(({ id, label, style }) => (
              <button key={id} type="button" aria-pressed={highlight === id}
                onClick={() => setHighlight((current) => current === id ? null : id)}
                className={'flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs text-white/75 ' +
                  (highlight === id ? 'border-white/40 bg-white/10' : 'border-transparent hover:bg-white/5')}>
                <span aria-hidden="true" className={'grid h-4 w-4 place-items-center rounded border ' + style}>
                  {id === 'occupied' ? '×' : ''}
                </span>{label}
              </button>
            ))}
          </div>
          {wantsSeatAlert && <SeatAlertButton key={partySize} show={show} movieTitle={movie?.title} seats={partySize} />}
          <ul aria-label="Seats left" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/65">
            <li className="font-semibold text-emerald-400">
              {layoutOnly ? `${mapped.total} seats mapped`
                : mapped.unknown ? `${mapped.available} confirmed free`
                : `${mapped.available} of ${mapped.total} free`}
            </li>
            {priceBands.map(({ price, available, partial }) => (
              <li key={price}><b className="font-bold text-white/90">{seatPrice.format(price)}</b>
                {available === 0 && ' sold out'}{available > 0 && ` ${available} ${partial ? 'confirmed' : 'left'}`}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-white/50">
            Updated {new Date(layout.snapshot_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.
            {refreshFailed ? ` New seats could not be loaded, so this is the last map (${seatMapAge(layout)}).` : ' Availability can change before booking.'}{' '}
            <button type="button" onClick={refreshSeats} className="font-semibold text-white/75 underline hover:text-white">Refresh</button>
          </p>
        </>}
        </div>
      </motion.div>

      {!showTheatre && <footer className="sticky -bottom-4 z-20 -mx-4 -mb-4 mt-4 flex items-center gap-2 border-t border-white/10 bg-[#101115] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:-bottom-5 sm:-mx-5 sm:-mb-5 sm:px-5">
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="truncate font-bold leading-tight">{picked ? picked.label : show.platformLabel}</p>
          <p className="mt-0.5 truncate text-xs text-white/65">
            {picked ? [Number.isFinite(picked.price) && seatPrice.format(picked.price), picked.view && `View ${picked.view.score}/100`]
              .filter(Boolean).join(' · ') : layout === null ? 'Loading seats…' : layoutOnly || !rows.length ? 'Choose seats on the booking site'
                : !mapped.available && !mapped.unknown ? 'Sold out' : 'No seats together. Try fewer seats.'}
          </p>
        </div>
        {rows.length > 0 && <button ref={modeButton} type="button" aria-label="Explore theatre in 3D"
          onClick={() => { setPopup(null); setShowTheatre(true); }}
          className="btn-outline h-12 rounded-xl px-4 py-0 text-sm">
          <Box size={16} aria-hidden="true" /> 3D
        </button>}
        {bookingUrl && <a href={bookingUrl} target="_blank" rel="noopener noreferrer" aria-label={'Book on ' + show.platformLabel}
          className="btn-primary h-12 rounded-xl px-5 py-0 text-sm">
          Book<span className="hidden sm:inline"> on {show.platformLabel}</span> <ExternalLink size={15} aria-hidden="true" />
        </a>}
      </footer>}
    </dialog>,
    document.body,
  );
}
