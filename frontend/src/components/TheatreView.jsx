import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Armchair, Focus, Maximize, Minimize, Minus, Monitor, Play, Plus, Rotate3d, Square, VolumeX } from 'lucide-react';
import { theatreSeats, theatreSightline, movieTheatreTrailer, theatreWidth } from '../theatrePreview';
import { createTheatreScene } from '../theatreScene';
import { seatName as seatLabel } from '../seatMapGeometry';
import { hallView as measureHall, viewScore } from '../viewScore';
import TheatreYouTubePlayer from './TheatreYouTubePlayer';
import SeatPreview from './SeatPreview';

const priceFormat = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger',
});
const seatStates = { available: 'Available', unavailable: 'Already filled', unknown: 'Unverified' };
const seatState = (seat) => seat.offSale ? 'Not sold online' : seatStates[seat.status];
const displaySeat = ({ label, row }) => seatLabel(row, label);

export default function TheatreView({ rows, screenSide, movie, initialSeat, recommended, sectionName, onBack,
  onSeatChange, bookingUrl, platformLabel, oldMap = '' }) {
  const stage = useRef(null);
  const videoLayer = useRef(null);
  const seatPopup = useRef(null);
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
  const [sceneReady, setSceneReady] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [lookingAway, setLookingAway] = useState(false);
  const [touring, setTouring] = useState(false);
  const [cinemaFraming, setCinemaFraming] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [sound, setSound] = useState('');
  const trailerControl = useRef(null);
  const [comparison, setComparison] = useState([]);
  const [unavailable, setUnavailable] = useState(false);
  const seats = useMemo(() => theatreSeats(rows, screenSide), [rows, screenSide]);
  const dimensions = useMemo(() => theatreWidth(rows), [rows]);
  const focused = seats.find(({ id }) => id === focusedId);
  const suggested = recommended?.seats.map(({ column, label }) => ({
    id: `${recommended.rowIndex}:${column}`,
    label: displaySeat({ label, row: rows[recommended.rowIndex].label }),
  })) || [];
  const hall = useMemo(() => measureHall(rows, screenSide), [rows, screenSide]);
  const view = focused && viewScore(hall, focused.rowIndex, focused.column);
  const sightline = focused && theatreSightline(focused, dimensions.screenWidth);
  const ticketType = focused && (sectionName(focused.section) || 'Seat type unavailable');
  const seatName = focused && displaySeat(focused);
  const samePrice = focused && Number.isFinite(focused.price) ? seats.filter(({ price }) => price === focused.price) : [];
  const seatsLeft = samePrice.length && samePrice.every(({ status }) => status !== 'unknown')
    ? ` ${samePrice.filter(({ status }) => status === 'available').length} seats left at ${priceFormat.format(focused.price)}.` : '';
  const pinned = comparison.some(({ id }) => id === focusedId);
  const trailer = movieTheatreTrailer(movie);
  const artwork = [trailer?.type === 'youtube' && trailer.still, movie?.poster_url, movie?.fallback_poster_url].filter(Boolean);
  const artworkKey = artwork.join('\n');
  const title = movie?.title || 'MovieTracker';

  useEffect(() => {
    if (unavailable) return undefined;
    const element = stage.current;
    const loseContext = () => setUnavailable(true);
    let scene;
    try {
      scene = createTheatreScene(element, videoLayer.current, screen, viewSeat, () => setSceneReady(true), setLookingAway, setTouring);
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
    if (!engine.current || !seats.length) return;
    try {
      engine.current.setSeats(seats, dimensions);
    } catch {
      setUnavailable(true);
    }
  }, [seats, dimensions]);

  useEffect(() => {
    engine.current?.focus(hallView ? undefined : focused?.id);
    engine.current?.setSeatPopup(seatPopup.current, hallView ? focused?.id : undefined);
  }, [focused?.id, hallView]);
  useEffect(() => {
    if (focused) onSeatChange?.(focused);
  }, [focused, onSeatChange]);

  useEffect(() => {
    engine.current?.setArtwork(artworkKey ? artworkKey.split('\n') : []);
  }, [artworkKey, unavailable]);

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

  function viewSeat(id) {
    setFocusedId(id);
    setHallView(!id);
    setCinemaFraming(false);
  }

  function viewFromSeat() { if (focused) setHallView(false); }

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
    engine.current?.setTour(false);
    setCinemaFraming(true);
    setVideoError(false);
    setSound('');
    setPlaying(true);
  }

  // A film file that may not start with sound starts silent instead.
  const playVideoFile = useCallback((video) => {
    if (!video) { trailerControl.current = null; return; }
    trailerControl.current = { unmute() { video.muted = false; video.play().catch(() => {}); setSound('playing'); } };
    video.play().catch(() => { video.muted = true; setSound('muted'); video.play().catch(() => {}); });
  }, []);
  const stopTrailer = useCallback(() => setPlaying(false), []);
  const markTrailerError = useCallback(() => {
    setVideoError(true);
    setPlaying(false);
  }, []);

  function toggleComparison() {
    if (!focused) return;
    if (pinned) {
      setComparison((items) => items.filter(({ id }) => id !== focused.id));
    } else if (comparison.length < 2) {
      let image;
      try { image = engine.current?.captureSeat(focused.id); } catch { /* Sightline details are still usable. */ }
      setComparison((items) => [...items, { id: focused.id, image }]);
    }
  }

  return (
    <section className={`theatre-preview mt-3${cinemaFraming ? ' theatre-cinema' : ''}${playing ? ' theatre-projecting' : ''}${playing && sound === 'tap' ? ' theatre-tap-video' : ''}`} aria-label="3D theatre preview">
      <div className="theatre-toolbar">
        <div className="theatre-mode" aria-live="polite">
          <Armchair size={17} aria-hidden="true" />
          <span>{focused && !hallView ? `View from ${seatName}` : cinemaFraming ? 'Screen view' : 'Auditorium overview'}</span>
        </div>
        <div className="theatre-actions">
          <label className="sr-only" htmlFor="theatre-view-seat">Choose a seat viewpoint</label>
          <select id="theatre-view-seat" value={focused?.id || ''} onChange={(event) => viewSeat(event.target.value)} disabled={unavailable}>
            <option value="">Choose a seat viewpoint</option>
            {seats.map((seat) => (
              <option key={seat.id} value={seat.id}>{displaySeat(seat)} · {seatState(seat)}</option>
            ))}
          </select>
          <button className="theatre-tool" type="button" aria-pressed={cinemaFraming} disabled={unavailable}
            onClick={() => setCinemaFraming((enabled) => !enabled)}>
            <Monitor size={15} aria-hidden="true" /> Cinema view
          </button>
        </div>
      </div>

        <div className="theatre-stage" ref={stage} tabIndex={unavailable ? -1 : 0}
        role="group" aria-label="Auditorium, use arrow keys to look around and Home to face the screen">
        <div className="theatre-video-layer" ref={videoLayer} />
        {!unavailable && !sceneReady && <div className="theatre-scene-loading" role="status" aria-label="Loading the theatre seat map">
          <SeatPreview rows={rows} best={recommended} screenSide={screenSide}
            label="Seat map preview while the 3D theatre loads" className="theatre-scene-loading-map" />
          <span className="theatre-load-spinner" aria-hidden="true" />
          <span>Loading theatre seats</span>
        </div>}
        {!unavailable && <div className="theatre-stage-top">
          <div className="theatre-stage-controls" role="group" aria-label="Camera position">
            <button type="button" className="theatre-tool" aria-pressed={!hallView} disabled={!focused}
              onClick={viewFromSeat}><Armchair size={15} aria-hidden="true" /> From seat</button>
            <button type="button" className="theatre-tool" aria-pressed={hallView && !cinemaFraming}
              onClick={showHall}>Whole hall</button>
          </div>
          {suggested.length > 0 && <div className="theatre-stage-controls theatre-picks" role="group" aria-label="Suggested seat viewpoints">
            {suggested.map(({ id, label }) => <button type="button" key={id} className="theatre-tool"
              aria-label={`Preview suggested seat ${label}`} aria-pressed={!hallView && focusedId === id}
              onClick={() => viewSeat(id)}>{label}</button>)}
          </div>}
        </div>}
        {!unavailable && focused && <aside ref={seatPopup} className="theatre-seat-overlay" aria-label="Selected seat details">
          <div className="theatre-seat-overlay-heading">
            <strong>Seat {seatName}</strong>
            {seatState(focused) && <span className={`theatre-seat-state theatre-seat-state-${focused.status}`}>
              {seatState(focused)}
            </span>}
          </div>
          <div className="theatre-seat-ticket">
            <span>{ticketType}</span>
            <strong>{Number.isFinite(focused.price) ? priceFormat.format(focused.price) : 'Price unavailable'}</strong>
          </div>
          <dl className="theatre-seat-metrics">
            <div><dt>View</dt><dd>{view.score}/100</dd></div>
            <div><dt>Off-centre</dt><dd>{sightline.offCentre}°</dd></div>
            <div><dt>To screen</dt><dd>≈{sightline.distance} m</dd></div>
          </dl>
        </aside>}
        {!unavailable && <div className="theatre-stage-controls theatre-stage-tools" role="group" aria-label="View controls">
          {!playing && <button type="button" className="theatre-tool" aria-label="Turn all the way round" title="360° tour" aria-pressed={touring}
            onClick={() => engine.current?.setTour(!touring)}><Rotate3d size={16} aria-hidden="true" /></button>}
          <button type="button" className="theatre-tool" aria-label="Reset view" title="Reset view"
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
        {!unavailable && sceneReady && (lookingAway && !hallView
          ? <button type="button" className="theatre-face-screen" onClick={() => engine.current?.faceScreen()}>
            <Monitor size={15} aria-hidden="true" /> Face the screen</button>
          : hallView && !cinemaFraming && !playing && <p className="theatre-stage-hint">Drag to turn 360° · Tap a seat</p>)}
        {playing && <button type="button" className="theatre-playback-stop" aria-label="Stop movie preview" title="Stop preview" onClick={stopTrailer}>
          <Square size={14} aria-hidden="true" />
        </button>}
        {playing && sound === 'muted' && <button type="button" className="theatre-sound" onClick={() => trailerControl.current?.unmute()}>
          <VolumeX size={15} aria-hidden="true" /> Turn on sound</button>}
        {playing && sound === 'tap' && <p className="theatre-sound theatre-sound-hint" role="status">Tap the screen to play</p>}
        {playing && sound === 'silent-only' && trailer?.externalUrl && <a className="theatre-sound" href={trailer.externalUrl}
          target="_blank" rel="noopener noreferrer">Watch with sound on YouTube</a>}
        {fullscreenError && <p className="theatre-stage-notice" role="status">This browser couldn’t open fullscreen.</p>}
        {unavailable && <div className="theatre-no-webgl" role="status">
          <p>3D preview is unavailable on this device.</p>
          <button type="button" className="btn-outline px-3 py-2 text-sm" onClick={onBack}>Back to 2D map</button>
        </div>}
      </div>

      <div className="theatre-booking">
        <div className="theatre-booking-seat" aria-live="polite">
          <strong>{seatName ? `Seat ${seatName}` : 'Choose a seat'}</strong>
          <p>{focused ? [Number.isFinite(focused.price) && priceFormat.format(focused.price),
            focused.status === 'unavailable' ? seatState(focused) : `${view.score}/100 · ${view.quality}`].filter(Boolean).join(' · ')
            : 'Tap a seat to see its view'}</p>
        </div>
        {bookingUrl && <a className="btn-primary" href={bookingUrl} target="_blank" rel="noopener noreferrer"
          aria-label={`Book on ${platformLabel || 'the ticketing site'}. Choose your seats there.`}>
          Book<span className="theatre-booking-platform"> on {platformLabel || 'ticketing site'}</span> <ArrowUpRight size={16} aria-hidden="true" />
        </a>}
      </div>
      {focused && <div className="theatre-score">
        <strong>{view.score}<small>/100</small></strong>
        <div>
          <p>{view.quality}</p>
          <p>{view.reason}. {sightline.screenAngle}° screen span, ≈{sightline.distance} m away.{seatsLeft}</p>
        </div>
        {sceneReady && !unavailable && <button type="button" className="theatre-tool" aria-pressed={pinned}
          disabled={!pinned && comparison.length >= 2} onClick={toggleComparison}>
          {pinned ? 'Remove from comparison' : 'Compare'}
        </button>}
      </div>}
      {comparison.length > 0 && <section className="theatre-comparison" aria-label="Compare seat views">
        <div className="theatre-comparison-header">
          <h3>Compare seat views</h3>
          <button type="button" className="theatre-tool" onClick={() => setComparison([])}>Clear comparison</button>
        </div>
        {comparison.length === 1 && <p className="text-xs text-white/65">Choose another seat, then add it to compare both views.</p>}
        <div className="theatre-comparison-grid">
          {comparison.map(({ id, image }) => {
            const seat = seats.find((item) => item.id === id);
            if (!seat) return null;
            const view = theatreSightline(seat, dimensions.screenWidth);
            const name = displaySeat(seat);
            return <article className="theatre-compare-seat" key={id}>
              {image && <img src={image} alt={`Auditorium view from seat ${name}`} />}
              <div className="theatre-compare-details">
                <strong>Seat {name}</strong>
                <p>{[seatState(seat), sectionName(seat.section), Number.isFinite(seat.price)
                  ? priceFormat.format(seat.price) : null].filter(Boolean).join(' · ')}</p>
                <p>{view.screenAngle}° screen span · {view.offCentre}° off-centre · ≈{view.distance} m</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="theatre-tool" onClick={() => {
                    viewSeat(id);
                    stage.current?.scrollIntoView({ block: 'nearest' });
                    stage.current?.focus({ preventScroll: true });
                  }}>View seat {name}</button>
                  <button type="button" className="theatre-tool" aria-label={`Remove seat ${name} from comparison`}
                    onClick={() => setComparison((items) => items.filter((item) => item.id !== id))}>Remove</button>
                </div>
              </div>
            </article>;
          })}
        </div>
      </section>}
      {!unavailable && <div className="theatre-footer">
        <p className="text-xs text-white/65">Tap a seat to see its view · Drag to turn 360° · Scroll or pinch to zoom</p>
        <div className="theatre-key">
          <span><i className="theatre-swatch theatre-swatch-free" /> Available</span>
          <span><i className="theatre-swatch theatre-swatch-taken" /> Occupied</span>
          <span><i className="theatre-swatch theatre-swatch-unknown" /> Unverified</span>
        </div>
        <p className="text-xs text-white/55">{oldMap ? `Seats ${oldMap}; check them before booking. ` : ''}Seat layout from the map. Screen size and sightlines are estimated.</p>
        {videoError && <p role="status" className="text-xs text-white/60">Preview playback is unavailable.</p>}
      </div>}

      {!unavailable && createPortal(
        playing && trailer ? (trailer.type === 'youtube'
          ? <TheatreYouTubePlayer title={`${title} trailer`} src={trailer.src} control={trailerControl} onStatus={setSound} onEnd={stopTrailer} onError={markTrailerError} />
          : <video ref={playVideoFile} aria-label={`${title} trailer`} src={trailer.src} autoPlay playsInline
            onEnded={stopTrailer} onError={markTrailerError} />)
          : <div className="theatre-screen-idle">
            {trailer && <button type="button" className="theatre-screen-play-icon" aria-label={`Play ${title} preview`}
              title="Play preview" onClick={startTrailer}><Play size={27} fill="currentColor" aria-hidden="true" /></button>}
          </div>,
        screen,
      )}
    </section>
  );
}
