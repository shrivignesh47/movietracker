import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Armchair, Film, Focus, Maximize, Minimize, Minus, Monitor, Play, Plus, Square } from 'lucide-react';
import { seatMapColumnCount } from '../seatMapGeometry';
import { theatreSeats, theatreSightline, theatreTrailer, theatreWidth } from '../theatrePreview';
import { createTheatreScene } from '../theatreScene';
import TheatreYouTubePlayer from './TheatreYouTubePlayer';
import './theatre-view.css';

const priceFormat = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0,
});
const seatStates = { available: 'Available', unavailable: 'Already filled', unknown: 'Unverified' };

export default function TheatreView({ rows, screenSide, movie, initialSeat, recommended, sectionName, onBack }) {
  const stage = useRef(null);
  const videoLayer = useRef(null);
  const engine = useRef(null);
  const [screen] = useState(() => {
    const element = document.createElement('div');
    element.className = 'theatre-screen';
    return element;
  });
  const firstPick = recommended?.seats[0];
  const [focusedId, setFocusedId] = useState(() => initialSeat
    ? `${initialSeat.rowIndex}:${initialSeat.column}`
    : firstPick ? `${recommended.rowIndex}:${firstPick.column}` : '');
  const [hallView, setHallView] = useState(!focusedId);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(!initialSeat);
  const [cinemaFraming, setCinemaFraming] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const seats = useMemo(() => theatreSeats(rows, screenSide), [rows, screenSide]);
  const dimensions = useMemo(() => theatreWidth(seatMapColumnCount(rows)), [rows]);
  const focused = seats.find(({ id }) => id === focusedId);
  const suggested = recommended?.seats.map(({ column, label }) => ({
    id: `${recommended.rowIndex}:${column}`,
    label: `${rows[recommended.rowIndex].label} · ${label}`,
  })) || [];
  const sightline = focused && theatreSightline(focused, dimensions.screenWidth);
  const ticketType = focused && (sectionName(focused.section) || 'Seat type unavailable');
  const trailer = theatreTrailer(movie?.trailer) || theatreTrailer(movie?.fallback_trailer);
  const title = movie?.title || 'MovieTracker';

  useEffect(() => {
    if (unavailable) return undefined;
    const element = stage.current;
    const loseContext = () => setUnavailable(true);
    let scene;
    try {
      scene = createTheatreScene(element, videoLayer.current, screen, chooseSeat);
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
    engine.current?.setSeats(seats, dimensions);
  }, [seats, dimensions]);

  useEffect(() => {
    engine.current?.focus(hallView ? undefined : focused?.id);
  }, [focused?.id, hallView]);

  useEffect(() => {
    engine.current?.setCinemaFraming(cinemaFraming);
  }, [cinemaFraming]);

  useEffect(() => {
    engine.current?.setLightsDimmed(playing);
  }, [playing]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  function chooseSeat(id) {
    setFocusedId(id);
    setHallView(!id);
    if (id) {
      setPlaying(false);
      setTrailerVisible(false);
      setCinemaFraming(false);
    }
  }

  function showHall() {
    setHallView(true);
    setCinemaFraming(false);
  }

  async function toggleFullscreen() {
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === stage.current) await document.exitFullscreen();
      else await stage.current.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }

  function startTrailer() {
    setHallView(!focused);
    setCinemaFraming(true);
    setPlaying(true);
  }

  const stopTrailer = useCallback(() => setPlaying(false), []);
  const markTrailerError = useCallback(() => {
    setVideoError(true);
    setPlaying(false);
  }, []);

  return (
    <section className={`theatre-preview mt-3${cinemaFraming ? ' theatre-cinema' : ''}`} aria-label="3D theatre preview">
      <div className="theatre-toolbar">
        <div className="theatre-mode" aria-live="polite">
          <Armchair size={17} aria-hidden="true" />
          <span>{focused && !hallView ? `${focused.row} · Seat ${focused.label}` : cinemaFraming ? 'Screen view' : 'Auditorium overview'}</span>
        </div>
        <div className="theatre-actions">
          <label className="sr-only" htmlFor="theatre-view-seat">Choose a seat viewpoint</label>
          <select id="theatre-view-seat" value={focused?.id || ''} onChange={(event) => chooseSeat(event.target.value)} disabled={unavailable}>
            <option value="">Choose a seat viewpoint</option>
            {seats.map((seat) => (
              <option key={seat.id} value={seat.id}>{seat.row} · {seat.label} · {seatStates[seat.status]}</option>
            ))}
          </select>
          <button className="theatre-tool" type="button" aria-pressed={cinemaFraming} disabled={unavailable}
            onClick={() => setCinemaFraming((enabled) => !enabled)}>
            <Monitor size={15} aria-hidden="true" /> Cinema view
          </button>
          {!trailerVisible && trailer && !videoError && <button type="button" className="theatre-tool"
            onClick={() => setTrailerVisible(true)} disabled={unavailable}>
            <Film size={15} aria-hidden="true" /> Show trailer
          </button>}
        </div>
      </div>

      <div className="theatre-stage" ref={stage} tabIndex={unavailable ? -1 : 0}
        role="group" aria-label="Auditorium, use arrow keys to look around and Home to face the screen">
        <div className="theatre-video-layer" ref={videoLayer} />
        {!unavailable && <div className="theatre-stage-top">
          <div className="theatre-stage-controls" role="group" aria-label="Camera position">
            <button type="button" className="theatre-tool" aria-pressed={!hallView} disabled={!focused}
              onClick={() => chooseSeat(focusedId)}><Armchair size={15} aria-hidden="true" /> From seat</button>
            <button type="button" className="theatre-tool" aria-pressed={hallView && !cinemaFraming}
              onClick={showHall}>Whole hall</button>
          </div>
          {suggested.length > 0 && <div className="theatre-stage-controls theatre-picks" role="group" aria-label="Suggested seat viewpoints">
            {suggested.map(({ id, label }) => <button type="button" key={id} className="theatre-tool"
              aria-label={`Preview suggested seat ${label}`} aria-pressed={!hallView && focusedId === id}
              onClick={() => chooseSeat(id)}>{label}</button>)}
          </div>}
        </div>}
        {!unavailable && focused && !hallView && <aside className="theatre-seat-overlay" aria-label="Selected seat details">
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
        {!unavailable && <div className="theatre-stage-controls theatre-stage-tools" role="group" aria-label="View controls">
          <button type="button" className="theatre-tool" aria-label="Face screen"
            onClick={() => engine.current?.faceScreen()}><Focus size={16} aria-hidden="true" /></button>
          <button type="button" className="theatre-tool" aria-label="Zoom out"
            onClick={() => engine.current?.zoomBy(1.2)}><Minus size={15} aria-hidden="true" /></button>
          <button type="button" className="theatre-tool" aria-label="Zoom in"
            onClick={() => engine.current?.zoomBy(1 / 1.2)}><Plus size={15} aria-hidden="true" /></button>
          {document.fullscreenEnabled && <button type="button" className="theatre-tool"
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
          </button>}
        </div>}
        {playing && <button type="button" className="theatre-playback-stop" onClick={stopTrailer}>
          <Square size={13} aria-hidden="true" /> Stop trailer
        </button>}
        {fullscreenError && <p className="theatre-stage-notice" role="status">This browser couldn’t open fullscreen.</p>}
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
        <p className="text-xs text-white/55">Seat layout from the map. Screen size and sightlines are estimated.</p>
        {videoError && <p role="status" className="text-xs text-white/60">This trailer could not play.</p>}
        {(playing || videoError) && trailer?.externalUrl && <a className="theatre-trailer-link" href={trailer.externalUrl}
          target="_blank" rel="noopener noreferrer">Open on YouTube <ArrowUpRight size={13} aria-hidden="true" /></a>}
      </div>}

      {!unavailable && createPortal(
        playing && trailer ? (trailer.type === 'youtube'
          ? <TheatreYouTubePlayer title={`${title} trailer`} src={trailer.src} onEnd={stopTrailer} onError={markTrailerError} />
          : <video aria-label={`${title} trailer`} src={trailer.src} autoPlay playsInline
            onEnded={stopTrailer} onError={markTrailerError} />)
          : trailerVisible && trailer && !videoError ? (
            <button type="button" className="theatre-screen-play" aria-label={`Play ${title} trailer`}
              onClick={startTrailer}>
              {(trailer.thumbnail || movie?.poster_url) && <img src={trailer.thumbnail || movie.poster_url} alt=""
                onError={(event) => { event.currentTarget.hidden = true; }} />}
              <span className="theatre-screen-play-icon"><Play size={34} fill="currentColor" aria-hidden="true" /></span>
              <span className="theatre-screen-caption">{title} trailer</span>
            </button>
          ) : trailerVisible ? <div className="theatre-screen-title"><strong>{title}</strong>
            <span>{videoError ? 'Playback unavailable' : 'Trailer unavailable'}</span>
          </div> : <div className="theatre-screen-idle" aria-hidden="true" />,
        screen,
      )}
    </section>
  );
}
