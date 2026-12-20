import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Armchair, Focus, Maximize, Minus, Play, Plus, Square } from 'lucide-react';
import { theatreSeats, theatreSightline, theatreTrailer, theatreWidth } from '../theatrePreview';
import { createTheatreScene } from '../theatreScene';
import './theatre-view.css';

const priceFormat = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0,
});
const seatStates = { available: 'Available', unavailable: 'Occupied', unknown: 'Unverified' };

export default function TheatreView({ rows, screenSide, movie, initialSeat, sectionName, onBack }) {
  const stage = useRef(null);
  const videoLayer = useRef(null);
  const engine = useRef(null);
  const [screen] = useState(() => {
    const element = document.createElement('div');
    element.className = 'theatre-screen';
    return element;
  });
  const [focusedId, setFocusedId] = useState(initialSeat
    ? `${initialSeat.rowIndex}:${initialSeat.column}` : '');
  const [playing, setPlaying] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const seats = useMemo(() => theatreSeats(rows, screenSide), [rows, screenSide]);
  const { screenWidth } = useMemo(() => theatreWidth(seats), [seats]);
  const focused = seats.find(({ id }) => id === focusedId);
  const sightline = focused && theatreSightline(focused, screenWidth);
  const ticketType = focused && (sectionName(focused.section) || 'Seat type unavailable');
  const trailer = theatreTrailer(movie?.trailer) || theatreTrailer(movie?.fallback_trailer);
  const title = movie?.title || 'MovieTracker';

  useEffect(() => {
    if (unavailable) return undefined;
    const element = stage.current;
    const loseContext = () => setUnavailable(true);
    let scene;
    try {
      scene = createTheatreScene(element, videoLayer.current, screen, setFocusedId);
      engine.current = scene;
    } catch {
      setUnavailable(true);
    }
    element.addEventListener('webglcontextlost', loseContext, true);
    return () => {
      element.removeEventListener('webglcontextlost', loseContext, true);
      scene?.dispose();
      engine.current = null;
    };
  }, [screen, unavailable]);

  useEffect(() => {
    engine.current?.setSeats(seats);
  }, [seats]);

  useEffect(() => {
    engine.current?.focus(focused?.id);
  }, [focused?.id]);

  return (
    <section className="theatre-preview mt-4" aria-label="3D theatre preview">
      <div className="theatre-toolbar">
        <div className="theatre-mode" aria-live="polite">
          <Armchair size={17} aria-hidden="true" />
          <span>{focused ? `${focused.row} · Seat ${focused.label}` : 'Auditorium overview'}</span>
        </div>
        <div className="theatre-actions">
          <label className="sr-only" htmlFor="theatre-view-seat">Choose a seat viewpoint</label>
          <select id="theatre-view-seat" value={focused?.id || ''} onChange={(event) => setFocusedId(event.target.value)} disabled={unavailable}>
            <option value="">Choose a seat viewpoint</option>
            {seats.map((seat) => (
              <option key={seat.id} value={seat.id}>{seat.row} · {seat.label} · {seatStates[seat.status]}</option>
            ))}
          </select>
          {focused && <button className="theatre-tool" type="button" onClick={() => setFocusedId('')} disabled={unavailable}>
            <Maximize size={14} aria-hidden="true" /> Overview
          </button>}
          <button className="theatre-tool" type="button" onClick={() => engine.current?.faceScreen()} disabled={unavailable}>
            <Focus size={14} aria-hidden="true" /> Face screen
          </button>
          <div className="theatre-actions" role="group" aria-label="3D view zoom">
            <button type="button" className="theatre-tool" aria-label="Zoom out" disabled={unavailable}
              onClick={() => engine.current?.zoomBy(1.2)}><Minus size={15} /></button>
            <button type="button" className="theatre-tool" aria-label="Zoom in" disabled={unavailable}
              onClick={() => engine.current?.zoomBy(1 / 1.2)}><Plus size={15} /></button>
          </div>
        </div>
      </div>

      <div className="theatre-stage" ref={stage}>
        <div className="theatre-video-layer" ref={videoLayer} />
        {!unavailable && focused && <aside className="theatre-seat-overlay" aria-label="Selected seat details">
          <div className="theatre-seat-overlay-heading">
            <strong>Row {focused.row} · Seat {focused.label}</strong>
            {seatStates[focused.status] && <span className={`theatre-seat-state theatre-seat-state-${focused.status}`}>
              {seatStates[focused.status]}
            </span>}
          </div>
          <div className="theatre-seat-ticket">
            <span>{ticketType}</span>
            <strong>{Number.isFinite(focused.price) ? priceFormat.format(focused.price) : 'Price unavailable'}</strong>
          </div>
          <dl className="theatre-seat-metrics">
            <div><dt>Screen span</dt><dd>{sightline.screenAngle}°</dd></div>
            <div><dt>Off-centre</dt><dd>{sightline.offCentre}°</dd></div>
            <div><dt>To screen</dt><dd>≈{sightline.distance} m</dd></div>
          </dl>
        </aside>}
        {unavailable && <div className="theatre-no-webgl" role="status">
          <p>3D preview is unavailable on this device.</p>
          <button type="button" className="btn-outline px-3 py-2 text-sm" onClick={onBack}>Back to 2D map</button>
        </div>}
      </div>

      {!unavailable && <div className="theatre-footer">
        <div className="theatre-key">
          <span><i className="theatre-swatch theatre-swatch-free" /> Available</span>
          <span><i className="theatre-swatch theatre-swatch-taken" /> Occupied</span>
          <span><i className="theatre-swatch theatre-swatch-unknown" /> Unverified</span>
        </div>
        {playing && <button type="button" className="theatre-tool" onClick={() => setPlaying(false)}>
          <Square size={14} aria-hidden="true" /> Stop trailer
        </button>}
        {videoError && <p role="status" className="text-xs text-white/60">This trailer could not play.</p>}
        {playing && trailer?.externalUrl && <a className="theatre-trailer-link" href={trailer.externalUrl}
          target="_blank" rel="noopener noreferrer">Open on YouTube <ArrowUpRight size={13} aria-hidden="true" /></a>}
      </div>}
      {!unavailable && <p className="mt-3 text-xs text-white/60">
        Tap a chair for its approximate sightline. Drag to look around and scroll or use the zoom buttons to get closer.
      </p>}

      {!unavailable && createPortal(
        playing && trailer ? (trailer.type === 'youtube'
          ? <iframe title={`${title} trailer`} src={trailer.src} referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
          : <video aria-label={`${title} trailer`} src={trailer.src} controls autoPlay playsInline
            onError={() => { setPlaying(false); setVideoError(true); }} />)
          : trailer && !videoError ? (
            <button type="button" className="theatre-screen-play" aria-label={`Play ${title} trailer`}
              onClick={() => setPlaying(true)}>
              {(trailer.thumbnail || movie?.poster_url) && <img src={trailer.thumbnail || movie.poster_url} alt=""
                onError={(event) => { event.currentTarget.hidden = true; }} />}
              <span className="theatre-screen-play-icon"><Play size={34} fill="currentColor" aria-hidden="true" /></span>
              <span className="theatre-screen-caption">{title} trailer</span>
            </button>
          ) : <div className="theatre-screen-title"><strong>{title}</strong>
            <span>{videoError ? 'Playback unavailable' : 'Trailer unavailable'}</span>
          </div>,
        screen,
      )}
    </section>
  );
}
