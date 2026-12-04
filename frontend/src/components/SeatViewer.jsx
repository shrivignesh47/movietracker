import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { seatLayout } from '../api';
import { recommendSeats } from '../seatRecommendations';
import SeatPreview from './SeatPreview';

export default function SeatViewer({ show, onClose, initialPartySize = 2, preferences }) {
  const dialogRef = useRef(null);
  const [layout, setLayout] = useState(null);
  const [partySize, setPartySize] = useState(initialPartySize);
  const [rowIndex, setRowIndex] = useState(-1);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState('map');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  useEffect(() => {
    let current = true;
    setLayout(null);
    seatLayout(show, { count: initialPartySize, centreOnly: preferences?.centreOnly, skipFront: preferences?.skipFront }).then(({ data }) => {
      if (current) setLayout(data?.available && (data.rows?.length || data.summary) ? data : false);
    }).catch(() => { if (current) setLayout(false); });
    return () => { current = false; };
  }, [show, revision, initialPartySize, preferences?.centreOnly, preferences?.skipFront]);

  const rows = layout?.rows ?? [];
  const recommended = rows.length ? recommendSeats(rows, partySize, preferences) : null;
  const visible = rowIndex === -1 ? rows : rows.slice(rowIndex, rowIndex + 1);
  const columns = rows.length ? Math.max(...rows.flatMap((row) => row.seats.map((seat) => seat.column))) : 0;
  const focus = selected || (recommended ? { rowIndex: recommended.rowIndex, column: recommended.seats[0].column,
    row: rows[recommended.rowIndex].label, seat: recommended.seats[0].label } : null);
  const offset = focus ? (focus.column - (columns + 1) / 2) / columns : 0;
  const depth = focus ? focus.rowIndex / Math.max(1, rows.length - 1) : 0;

  return (
    <dialog ref={dialogRef} onCancel={onClose}
      aria-labelledby="seat-viewer-heading"
      className="m-auto max-h-[90dvh] w-[min(94vw,52rem)] overflow-auto rounded-2xl border border-white/15 bg-[#15151c] p-5 text-white backdrop:bg-black/75 sm:p-7">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="seat-viewer-heading" className="text-xl font-bold">{show.theatre}</h2>
          <p className="mt-1 text-sm text-white/65">{show.time} · {show.platformLabel}</p>
        </div>
        <button type="button" autoFocus onClick={onClose} aria-label="Close seat map" className="rounded-lg border border-white/15 p-2"><X size={18} /></button>
      </header>

      {layout === null && <p role="status" className="mt-6 text-sm text-white/65">Checking seat availability...</p>}
      {layout === false && <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4">
        <h3 className="font-semibold">Seat map coming soon</h3>
        <p className="mt-1 text-sm text-white/65">
          {Number.isInteger(show.avail) ? `${show.avail} seats available for this show. ` : ''}
          Open the booking platform to see current availability.
        </p>
      </div>}
      {layout?.summary && !rows.length && <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4">
        <p className="font-semibold">{layout.summary.available} of {layout.summary.total} seats available</p>
        {layout.summary.seats.length > 0 && <p className="mt-1 text-sm text-emerald-300">Suggested seats {layout.summary.seats.join(', ')}</p>}
        {layout.summary.preview.length > 0 && <SeatPreview summary={layout.summary}
          className="mx-auto mt-3 h-auto w-full max-w-sm rounded-xl bg-black/25" label="Seat layout preview" />}
        <p className="mt-1 text-sm text-white/65">Open the booking platform to see individual seat labels and availability.</p>
      </div>}
      {rows.length > 0 && <>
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
          <button className="btn-outline px-3 py-2 text-sm" type="button" onClick={() => {
            setSelected(null);
            setRowIndex(-1);
            setRevision((value) => value + 1);
          }}>Refresh seats</button>
        </div>
        <p className="mt-4 rounded-lg bg-accent-500/10 p-3 text-sm">
          {recommended
            ? `Suggested seats: row ${rows[recommended.rowIndex].label}, ${recommended.seats.map((seat) => seat.label).join(', ')}`
            : 'No available seats together matched your group size.'}
        </p>
        <p className="mt-3 text-xs text-white/65">Green available · Grey unavailable · Pink suggested. Selecting a seat here only highlights it.</p>
        {selected && <p role="status" className="mt-2 text-sm">Selected row {selected.row}, seat {selected.seat}</p>}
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
          <p className="mx-auto mb-5 w-3/4 rounded-t-[50%] border-t-2 border-accent-300/70 pt-2 text-center text-[10px] uppercase tracking-widest text-white/65">Screen</p>
          <div className="min-w-max space-y-1.5">
            {visible.map((row, index) => {
              const actual = rowIndex < 0 ? index : rowIndex;
              return <div key={actual} className="grid items-center gap-1" style={{ gridTemplateColumns: '2rem repeat(' + columns + ', 2rem)' }}>
                <span className="text-xs font-semibold text-white/70"> {row.label}</span>
                {row.seats.map((seat) => {
                  const suggested = recommended?.rowIndex === actual && recommended.seats.some((item) => item.column === seat.column);
                  const chosen = selected?.rowIndex === actual && selected.column === seat.column;
                  return <button key={seat.column} type="button" disabled={seat.status !== 'available'}
                    aria-label={'Row ' + row.label + ', seat ' + seat.label + ', ' + seat.status}
                    aria-pressed={chosen} title={'Row ' + row.label + ' seat ' + seat.label}
                    style={{ gridColumn: seat.column + 1 }}
                    onClick={() => setSelected({ rowIndex: actual, column: seat.column, row: row.label, seat: seat.label })}
                    className={'h-8 overflow-hidden rounded text-[10px] font-semibold ' +
                      (chosen ? 'bg-white text-black' : suggested ? 'bg-accent-500 text-white' :
                        seat.status === 'available' ? 'bg-emerald-400/20 text-emerald-200' : 'bg-white/5 text-white/45')}>
                    {seat.label}
                  </button>;
                })}
              </div>;
            })}
          </div>
        </div>}
        <p className="mt-2 text-xs text-white/55">Updated {new Date(layout.snapshot_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST. Availability can change before booking.</p>
      </>}
      {show.url && <a href={show.url} target="_blank" rel="noopener noreferrer" className="btn-primary mt-5 px-4 py-2.5 text-sm">
        Open {show.platformLabel} <ExternalLink size={15} />
      </a>}
    </dialog>
  );
}
