import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { TheatreNavigation, theatrePreviewIdentity, theatrePreviewPath } from './theatreNavigation';
import { movies, theaters } from './api';
import { matchMovie } from './movieNavigation';
import { bookMyShowSeatUrl, todayISO } from './showtimeFilters';
import SeatViewer from './components/SeatViewer';
import Layout from './components/Layout';
import Login from './pages/Login';
import ResetPassword from './pages/ResetPassword';
import Home from './pages/Home';
import Telegram from './pages/Telegram';
import MoviesPage from './pages/Movies';
import MovieDetail from './pages/MovieDetail';
import AlertsPage from './pages/Alerts';
import AdminPage from './pages/Admin';
import PaymentResult from './pages/PaymentResult';
import DeleteMyData from './pages/DeleteMyData';

// Content pages
import About from './pages/About';
import Contact from './pages/Contact';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import Refunds from './pages/Refunds';
import DMCA from './pages/DMCA';
import FAQ from './pages/FAQ';
import HowItWorks from './pages/HowItWorks';
import Features from './pages/Features';
import Pricing from './pages/Pricing';
import Subscription from './pages/Subscription';

// No login wall: browsing the tracker is open to everyone.
// Sign-in is required to CREATE an alert (and to manage one).
function RestoredTheatre({ preview }) {
  const [active, setActive] = useState(true);
  const navigate = useNavigate();
  return <TheatreNavigation.Provider value={{ active, open: () => setActive(true), back: () => setActive(false) }}>
    <SeatViewer show={preview.show} movie={preview.movie} initialSeat={preview.initialSeat}
      onClose={() => navigate(preview.theatreFrom, { replace: true, state: preview.theatreFrom.state })} />
  </TheatreNavigation.Provider>;
}

function SharedTheatre({ search }) {
  const identity = useMemo(() => theatrePreviewIdentity(search), [search]);
  const [result, setResult] = useState(null);
  const expired = identity && identity.date < todayISO();
  const back = identity?.slug
    ? `/movies/${identity.city}/${identity.slug}?date=${identity.date}` : '/#tracker';

  useEffect(() => {
    if (!identity || expired) return;
    let active = true;
    const { platform, city, eventCode, date, slug, venueCode, sid } = identity;
    theaters(platform, eventCode, city, { date, slug }).then(({ data }) => {
      if (!active) return;
      const movie = data?.movie;
      for (const venue of data?.theaters ?? []) {
        const session = venue.sessions?.find((item) => {
          const timestamp = platform === 'district' && typeof item.iso === 'string'
            ? new Date(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(item.iso) ? item.iso : item.iso + 'Z') : null;
          const itemDate = item.date || (timestamp && Number.isFinite(timestamp.getTime()) ? todayISO(timestamp) : data.date);
          return String(item.sid) === sid && String(item.venueCode ?? venue.id) === venueCode &&
            (item.eventCode || (!data.allFormats && movie?.source_movie_id)) === eventCode && itemDate === date;
        });
        if (!session) continue;
        const preview = { movie: { ...movie, slug }, theatreFrom: back, show: {
          ...session, ...identity, url: session.bookingUrl || movie?.bookable_url,
          movieTitle: movie?.title, theatre: venue.name, platformLabel: platform === 'district' ? 'District' : 'BookMyShow',
        } };
        setResult({ identity, preview });
        if (slug && !movie?.trailer) {
          movies('both', city).then(({ data: catalogue }) => {
            if (!active) return;
            const listed = matchMovie(catalogue?.movies ?? [], slug, eventCode);
            if (listed?.trailer) setResult({ identity, preview: {
              ...preview, movie: { ...preview.movie, trailer: listed.trailer },
            } });
          }).catch(() => {});
        }
        return;
      }
      setResult({ identity });
    }).catch(() => { if (active) setResult({ identity }); });
    return () => { active = false; };
  }, [identity, expired, back]);

  if (identity && !expired && result?.identity === identity && result.preview) {
    return <RestoredTheatre key={search} preview={result.preview} />;
  }
  const loading = identity && !expired && result?.identity !== identity;
  const booking = identity && bookMyShowSeatUrl(identity);
  return <main className="grid min-h-dvh place-content-center gap-4 px-5 text-center">
    {loading ? <div role="status" aria-label="Loading selected show" className="mx-auto w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-left">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent-400/30 bg-accent-500/10">
          <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-accent-300/30 border-t-accent-300 motion-reduce:animate-none" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-white/90">Loading selected show</p>
          <p className="text-xs text-white/55">Finding the matching theatre and seats…</p>
        </div>
      </div>
      <div aria-hidden="true" className="mt-5 space-y-2 rounded-xl border border-white/10 bg-black/25 p-3">
        {[0, 1, 2, 3].map((row) => <div key={row} className="flex justify-center gap-1.5">
          {Array.from({ length: row % 2 ? 11 : 9 }, (_, seat) => <span key={seat}
            className="h-4 w-4 animate-pulse rounded border border-white/10 bg-white/[0.07] motion-reduce:animate-none"
            style={{ animationDelay: `${(row * 9 + seat) * 35}ms` }} />)}
        </div>)}
      </div>
    </div> : <p role="status">{!identity
      ? "Open a showtime’s seat map to explore its theatre in 3D."
      : expired ? 'This show date has passed.' : 'This showtime is no longer available or could not be loaded.'}</p>}
    <Link to={back} className="btn-outline px-4 py-2 text-sm">{identity?.slug ? 'Back to movie' : 'Browse movies'}</Link>
    {booking && !expired && !loading && <a href={booking} className="btn-outline px-4 py-2 text-sm">Open BookMyShow</a>}
  </main>;
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const initialLocationKey = useRef(location.key);
  const preview = location.pathname === '/theatre-preview' && location.state?.show ? location.state : null;
  const restored = preview && location.key === initialLocationKey.current;
  const from = preview && !restored && preview.theatreFrom;
  const theatreNavigation = {
    active: Boolean(from),
    open: (show, movie, initialSeat) => navigate(theatrePreviewPath(show, movie?.slug ||
      (/^\/movies\/[^/]+\/([a-z0-9-]+)$/i.exec(location.pathname)?.[1])), {
      state: { theatreFrom: location, show, movie, initialSeat },
    }),
    back: () => navigate(-1),
  };
  return (
    <TheatreNavigation.Provider value={theatreNavigation}>
    <Routes location={from || location}>
      <Route path="/theatre-preview" element={restored ? <RestoredTheatre preview={preview} />
        : <SharedTheatre search={location.search} />} />
      <Route element={<Layout />}>
        {/* Open tracker experience */}
        <Route path="/" element={<Home />} />
        <Route path="/movies" element={<Home />} />
        <Route path="/movies/:market/:listing" element={<MovieDetail />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/telegram" element={<Telegram />} />
        <Route path="/dashboard" element={<Home />} />

        {/* Payments */}
        <Route path="/payment/result" element={<PaymentResult />} />

        {/* Content */}
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/cancellation-refunds" element={<Refunds />} />
        <Route path="/refund-policy" element={<Refunds />} />
        <Route path="/dmca" element={<DMCA />} />
        <Route path="/faq" element={<FAQ />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/features" element={<Features />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/subscription" element={<Subscription />} />
        <Route path="/delete-my-data" element={<DeleteMyData />} />

      </Route>

      <Route path="/webuildin/admin" element={<AdminPage />} />
      {/* Optional auth (never forced) */}
      <Route path="/login" element={<Login />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </TheatreNavigation.Provider>
  );
}
