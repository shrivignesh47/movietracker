import { useEffect, useRef, useState } from 'react';
import { ExternalLink, RefreshCw, X } from 'lucide-react';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import { bookMyShowSeatUrl, showtimeKey } from '../showtimeFilters';
import SeatPreview from './SeatPreview';

const seatPrice = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export default function SeatViewer({ show, onClose, initialPartySize = 2, preferences }) {
  const dialogRef = useRef(null);
  const [snapshot, setSnapshot] = useState(null);
  const [partySize, setPartySize] = useState(initialPartySize);
  const [rowIndex, setRowIndex] = useState(-1);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState('map');
  const [revision, setRevision] = useState(0);
  const requestKey = JSON.stringify([showtimeKey(show), revision, initialPartySize, preferences?.centreOnly, preferences?.skipFront]);
  const layout = snapshot?.key === requestKey ? snapshot.layout : null;
  const bmsBookingUrl = bookMyShowSeatUrl(show);
  const bookingUrl = bmsBookingUrl || show.url;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  useEffect(() => {
    let current = true;
    seatLayout(show, { count: initialPartySize, centreOnly: preferences?.centreOnly, skipFront: preferences?.skipFront }).then(({ data }) => {
      if (current) setSnapshot({
        key: requestKey,
        layout: data?.available && (data.rows?.length || data.summary) ? data : false,
      });
    }).catch(() => { if (current) setSnapshot({ key: requestKey, layout: false }); });
    return () => { current = false; };
  }, [show, requestKey, initialPartySize, preferences?.centreOnly, preferences?.skipFront]);

  const rows = layout?.rows ?? [];
  const summary = rows.length === 0 ? layout?.summary : null;
  const screenAtBottom = layout?.screen_side === 'bottom';
  const recommended = rows.length ? recommendSeats(rows, partySize, { ...preferences, screenSide: layout.screen_side }) : null;
  const visible = rowIndex === -1 ? rows : rows.slice(rowIndex, rowIndex + 1);
  const allSeats = rows.flatMap((row) => row.seats);
  const availableCount = allSeats.filter((seat) => seat.status === 'available').length;
  const columns = allSeats.length ? Math.max(...allSeats.map((seat) => seat.column)) : 0;
  const focus = selected || (recommended ? { rowIndex: recommended.rowIndex, column: recommended.seats[0].column,
    row: rows[recommended.rowIndex].label, seat: recommended.seats[0].label } : null);
  const offset = focus ? (focus.column - (columns + 1) / 2) / columns : 0;
  const depthIndex = focus && (screenAtBottom ? rows.length - 1 - focus.rowIndex : focus.rowIndex);
  const depth = focus ? depthIndex / Math.max(1, rows.length - 1) : 0;
  const screen = <p className={'mx-auto w-3/4 rounded-t-[50%] border-t-2 border-accent-300/70 pt-2 text-center text-[10px] uppercase tracking-widest text-white/65 ' +
    (screenAtBottom ? 'mt-5' : 'mb-5')}>Screen</p>;

  return (
    <dialog ref={dialogRef} onCancel={onClose}
      aria-labelledby="seat-viewer-heading"
      className="m-auto max-h-[90dvh] w-[min(94vw,52rem)] overflow-auto rounded-2xl border border-white/15 bg-[#15151c] p-5 text-white backdrop:bg-black/75 sm:p-7">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="seat-viewer-heading" className="text-xl font-bold">{show.theatre}</h2>
          <p className="mt-1 text-sm text-white/65">{[show.date, show.time, show.platformLabel].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" autoFocus onClick={onClose} aria-label="Close seat map" className="rounded-lg border border-white/15 p-2"><X size={18} /></button>
      </header>

      {layout === null && <p role="status" className="mt-6 text-sm text-white/65">Checking seat availability...</p>}
      {layout === false && <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4">
        <h3 className="font-semibold">Seat map coming soon</h3>
        <p className="mt-1 text-sm text-white/65">Open the booking platform to see current availability.</p>
      </div>}
      {summary && <section className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4">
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
        <p role="status" className="mt-5 text-sm font-semibold">
          {availableCount} of {allSeats.length} mapped seats available
        </p>
        <div className="mt-5 flex flex-wrap items-end gap-3">
          <label className="text-xs text-white/75">Seats together
            <select className="glass-input mt-1 px-3 py-2 text-sm" value={partySize} onChange={(event) => setPartySize(Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((size) => <option key={size}>{size}</option>)}
            </select>
          </label>
          <label className="text-xs text-white/75">View row
            <select className="glass-input mt-1 px-3 py-2 text-sm" value={rowIndex} onChange={(event) => setRowIndex(Number(event.target.value))}>
              <option value={-1}>All rows</option>
              {rows.map((row, index) => <option key={index} value={index}>Row {row.label}</option>)}
            </select>
          </label>
        </div>
        <p className="mt-4 rounded-lg bg-accent-500/10 p-3 text-sm">
          {recommended
            ? `Suggested seats: row ${rows[recommended.rowIndex].label}, ${recommended.seats.map((seat) => seat.label).join(', ')}`
            : 'No available seats together matched your group size.'}
        </p>
        <p className="mt-3 text-xs text-white/65">Green available · Grey unavailable · Pink suggested. Selecting a seat here only highlights it.</p>
        {selected && <p role="status" className="mt-2 text-sm">
          {[`Selected row ${selected.row}, seat ${selected.seat}`, selected.section,
            Number.isFinite(selected.price) ? seatPrice.format(selected.price) : null].filter(Boolean).join(' · ')}
        </p>}
        <div className="mt-4 flex flex-wrap gap-2" aria-label="Seat display">
          <button type="button" aria-pressed={view === 'map'} className="btn-outline px-3 py-2 text-xs" onClick={() => setView('map')}>Seat map</button>
          <button type="button" aria-pressed={view === 'preview'} className="btn-outline px-3 py-2 text-xs" disabled={!focus} onClick={() => setView('preview')}>View from seat</button>
        </div>
        {view === 'preview' && focus ? <section className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-black/40 p-4 text-center">
          <h3 className="text-sm font-semibold">Row {focus.row} · Seat {focus.seat}</h3>
          <div className="relative mx-auto my-3 grid h-44 max-w-lg place-items-center overflow-hidden rounded-lg bg-gradient-to-b from-[#17151f] via-[#242031] to-[#09080c]" aria-hidden="true" style={{ perspective: '450px' }}>
            <div className="grid aspect-video place-items-center rounded-md border-2 border-white/60 bg-gradient-to-br from-white via-slate-200 to-indigo-300 shadow-[0_0_45px_rgba(191,199,255,0.25)]"
              style={{ width: (76 - depth * 38) + '%', transform: 'translateX(' + (-offset * 75) + '%) rotateY(' + (offset * 55) + 'deg)' }}>
              <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-700">Screen</span>
            </div>
          </div>
          <p className="text-xs text-white/65">Estimated from this seat’s row and column. Actual screen size and sightlines vary by auditorium.</p>
        </section> : <div className="mt-4 overflow-x-auto rounded-xl border border-white/10 bg-black/25 p-3">
          <div className="min-w-max">
            {!screenAtBottom && screen}
            {visible.map((row, index) => {
              const actual = rowIndex < 0 ? index : rowIndex;
              return <div key={actual} className={'grid items-center gap-1 ' +
                (index > 0 && row.gap_before ? 'mt-5' : index > 0 ? 'mt-1.5' : '')}
                style={{ gridTemplateColumns: '2rem repeat(' + columns + ', 2rem)' }}>
                <span className="text-xs font-semibold text-white/70"> {row.label}</span>
                {row.seats.map((seat) => {
                  const suggested = recommended?.rowIndex === actual && recommended.seats.some((item) => item.column === seat.column);
                  const chosen = selected?.rowIndex === actual && selected.column === seat.column;
                  const details = [`Row ${row.label}, seat ${seat.label}`, seat.section,
                    Number.isFinite(seat.price) ? seatPrice.format(seat.price) : null, seat.status].filter(Boolean).join(', ');
                  return <button key={seat.column} type="button" disabled={seat.status !== 'available'}
                    aria-label={details} aria-pressed={chosen} title={details}
                    style={{ gridColumn: seat.column + 1 }}
                    onClick={() => setSelected(chosen ? null : {
                      rowIndex: actual, column: seat.column, row: row.label, seat: seat.label,
                      section: seat.section, price: seat.price,
                    })}
                    className={'h-8 overflow-hidden rounded text-[10px] font-semibold ' +
                      (chosen ? 'bg-white text-black' : suggested ? 'bg-accent-500 text-white' :
                        seat.status === 'available' ? 'bg-emerald-400/20 text-emerald-200' : 'bg-white/5 text-white/45')}>
                    {seat.label}
                  </button>;
                })}
              </div>;
            })}
            {screenAtBottom && screen}
          </div>
        </div>}
        <p className="mt-2 text-xs text-white/55">
          Updated {new Date(layout.snapshot_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.
          {layout.source === 'seats.movie' ? ' Seat data via seats.movie.' : ''} Availability can change before booking.
        </p>
      </>}
      <div className="mt-5 flex flex-wrap gap-2">
        <button className="btn-outline px-3 py-2 text-sm" type="button" disabled={layout === null} onClick={() => {
          setSelected(null);
          setRowIndex(-1);
          setView('map');
          setRevision((value) => value + 1);
        }}><RefreshCw size={15} /> Refresh seats</button>
        {bookingUrl && <a href={bookingUrl} target="_blank" rel="noopener noreferrer" className="btn-primary px-4 py-2.5 text-sm">
          Open {show.platformLabel} <ExternalLink size={15} />
        </a>}
      </div>
    </dialog>
  );
}
