import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Building2, Bell, Calendar, Film, MapPin, Clock,
  ExternalLink, Armchair, SlidersHorizontal, ChevronDown, X, ArrowUpRight
} from 'lucide-react';
import { movies, theaters, telegram } from '../api';
import { matchMovie, openMovie, venueKey } from '../movieNavigation';
import TheaterSelect from '../components/TheaterSelect';
import AlertModal from '../components/AlertModal';
import SeatViewer from '../components/SeatViewer';
import BestSeats from '../components/BestSeats';
import { dayparts, groupShowtimes, showDaypart, showMinutes, showPrice, showtimeKey } from '../showtimeFilters';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';

const prettyCity = (code) =>
  code ? code.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';

const normTheaterName = (s) =>
  String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const PLATFORM_LABEL = { bookmyshow: 'BookMyShow', district: 'District' };
const PLATFORM_SHORT = { bookmyshow: 'BMS', district: 'District' };
const PLATFORM_HOME = { bookmyshow: 'https://in.bookmyshow.com/', district: 'https://www.district.in/movies' };
const PORTRAIT_POSTERS = {
  ET00519986: 'https://assets-in.bmscdn.com/iedb/movies/images/mobile/thumbnail/xlarge/makkal-kaavalan-et00519986-1796282982.jpg',
};
const DOOMSDAY_PREMIERE = '2026-12-17';
const DOOMSDAY_VARIANTS = [
  { id: 'ET00526306', language: 'English', format: 'MS-Infinity Vision 3D' },
  { id: 'ET00526312', language: 'Tamil', format: 'MS-Infinity Vision 3D' },
];
const doomsdayBooking = (variant, date) =>
  'https://in.bookmyshow.com/movies/coimbatore/avengers-doomsday/buytickets/' +
  variant.id + '/' + date.replaceAll('-', '') + '?etCodes=' + variant.id +
  '&language=' + variant.language.toLowerCase() + '&refEventCode=ET00439706';
const formatKey = (value) => String(value || '').toLowerCase().replace(/\bvsn\b/g, 'vision').replace(/[^a-z0-9]/g, '');

function seatCount(session) {
  if (!Number.isInteger(session.avail) || session.avail < 0) {
    return ({ available: 'Seats available', filling_fast: 'Filling fast', almost_full: 'Almost full' })[session.availability] || 'Check availability';
  }
  if (Number.isInteger(session.total) && session.total >= session.avail && session.total > 0 &&
      (session.platform !== 'bookmyshow' || session.total > 1)) {
    return session.avail + ' of ' + session.total + ' left';
  }
  return session.avail + (session.avail === 1 ? ' seat left' : ' seats left');
}

function showDetails(session, theater, bookingLinks) {
  return {
    ...session, theatre: theater.name, platformLabel: PLATFORM_LABEL[session.platform],
    url: session.bookingUrl || bookingLinks.find((item) => item.source === session.platform)?.url || PLATFORM_HOME[session.platform],
  };
}

function mergePlatformPayloads(entries, city) {
  const valid = entries.filter((e) => e.data && (e.data.movie || (e.data.theaters || []).length));
  if (!valid.length) {
    const first = entries[0]?.data || {};
    return {
      movie: null,
      theaters: [],
      suggestions: [],
      languages: [],
      showDates: [],
      blocked: entries.some((e) => e.data?.blocked),
      notListed: entries.every((e) => e.data?.notListed !== false),
      note: first.note || '',
      stats: { cinemaCount: 0, sessionCount: 0 },
      bookingLinks: [],
      date: first.date || null,
    };
  }

  // Merge movie metadata
  let mergedMovie = null;
  const bookingLinks = [];

  for (const { source, data } of valid) {
    if (data.movie) {
      if (!mergedMovie) {
        mergedMovie = { ...data.movie };
      } else {
        mergedMovie = {
          ...mergedMovie,
          poster_url: mergedMovie.poster_url || data.movie.poster_url,
          language: mergedMovie.language || data.movie.language,
          genre: mergedMovie.genre || data.movie.genre,
          duration: mergedMovie.duration || data.movie.duration,
          censor: mergedMovie.censor || data.movie.censor,
          release_date: mergedMovie.release_date || data.movie.release_date,
        };
      }
      if (data.movie.bookable_url && !bookingLinks.some((booking) => booking.source === source)) {
        bookingLinks.push({
          source,
          label: PLATFORM_LABEL[source] || source,
          url: data.movie.bookable_url,
        });
      }
    }
  }

  // Merge theaters by normalized name
  const theaterMap = new Map();
  const mergedTheaters = [];
  for (const { source, data } of valid) {
    for (const t of data.theaters || []) {
      const key = venueKey(t.name, city) || `${source}:${t.id}`;
      const taggedSessions = (t.sessions || []).map((s) => ({
        ...s, platform: source, bookingUrl: s.bookingUrl || data.movie?.bookable_url,
        eventCode: s.eventCode || data.movie?.source_movie_id,
        venueCode: s.venueCode ?? (String(t.id || '').startsWith('bms_') ? null : t.id),
        date: s.date || data.date,
        movieTitle: data.movie?.title, city,
      }));
      const existing = theaterMap.get(key);
      if (existing) {
        if (!existing.sources.includes(source)) existing.sources.push(source);
        existing.sessions.push(...taggedSessions);
        if (!existing.address && t.address) existing.address = t.address;
        if (!existing.chain && t.chain) existing.chain = t.chain;
        if (existing.distance == null && t.distance != null) existing.distance = t.distance;
      } else {
        const entry = {
          ...t,
          sources: [source],
          sessions: taggedSessions,
        };
        theaterMap.set(key, entry);
        mergedTheaters.push(entry);
      }
    }
  }

  // Merge suggestions by normalized name
  const suggMap = new Map();
  for (const { data } of valid) {
    for (const s of data.suggestions || []) {
      const key = normTheaterName(s.name);
      if (key && !suggMap.has(key)) suggMap.set(key, s);
    }
  }

  const showDates = [...new Set(valid.flatMap((e) => e.data.showDates || []))].sort();
  const langMap = new Map();
  for (const { data } of valid) {
    for (const l of data.languages || []) {
      const k = String(l).trim().toLowerCase();
      if (k && !langMap.has(k)) langMap.set(k, l);
    }
  }

  const note = mergedTheaters.length
    ? ''
    : valid.map((e) => e.data.note).find(Boolean) || '';

  return {
    movie: mergedMovie,
    theaters: mergedTheaters,
    suggestions: [...suggMap.values()],
    languages: [...langMap.values()],
    showDates,
    blocked: entries.every((e) => e.data?.blocked),
    notListed: false,
    note,
    stats: {
      cinemaCount: mergedTheaters.length,
      sessionCount: mergedTheaters.reduce((n, t) => n + groupShowtimes(t.sessions).length, 0),
    },
    bookingLinks,
    date: valid.map((e) => e.data.date).find(Boolean) || null,
  };
}

export default function MovieDetail() {
  const { market, listing } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const legacy = ['bookmyshow', 'district'].includes(market);
  const cityCode = legacy ? searchParams.get('city_code') || '' : market;
  const slug = legacy ? searchParams.get('slug') || '' : listing;
  const routeKey = market + '/' + listing + '?' + searchParams.toString();
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    const fallback = legacy ? {
      source: market, source_movie_id: listing, slug,
      alt_movie_id: searchParams.get('alt_id'), alt_slug: searchParams.get('alt_slug'),
    } : state?.movie;
    async function resolve() {
      let movie = fallback;
      if (cityCode && (!movie?.alt_movie_id || !movie?.title)) {
        try {
          const response = await movies('both', cityCode);
          movie = matchMovie(response.data?.movies || [], slug, fallback?.source_movie_id) ?? fallback;
        } catch { /* retain the existing listing when lookup is temporarily unavailable */ }
      }
      if (!active) return;
      if (legacy && movie?.slug && cityCode) {
        openMovie(navigate, cityCode, movie, { replace: true });
        return;
      }
      setResult({ key: routeKey, movie });
    }
    resolve();
    return () => { active = false; };
  }, [routeKey, legacy, cityCode, market, listing, slug, state, navigate, searchParams]);

  if (result?.key !== routeKey) return <p className="py-20 text-center" role="status">Finding the movie on both platforms...</p>;
  if (!result.movie?.source_movie_id) return <div className="py-16 text-center">
    <p>Could not find this movie in {prettyCity(cityCode)}.</p>
    <Link to="/#tracker" className="btn-outline mt-4">Browse movies</Link>
  </div>;
  return <MovieListings key={routeKey} catalog={result.movie} cityCode={cityCode} />;
}

function MovieListings({ catalog, cityCode }) {
  const navigate = useNavigate();
  const { source, source_movie_id: movieId, slug, alt_movie_id: altId, alt_slug: altSlug } = catalog;

  const [movie, setMovie] = useState(null);
  const [theaterList, setTheaterList] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [showDates, setShowDates] = useState([]);
  const [activeDate, setActiveDate] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [notListed, setNotListed] = useState(false);
  const [note, setNote] = useState('');
  const [stats, setStats] = useState(null);
  const [bookingLinks, setBookingLinks] = useState([]);
  const [selectedTheater, setSelectedTheater] = useState('');
  const [theaterQuery, setTheaterQuery] = useState('');
  const [language, setLanguage] = useState('');
  const [chooserOpen, setChooserOpen] = useState(false);
  const hasAsked = useRef(false);
  const [loading, setLoading] = useState(true);
  const [tgStatus, setTgStatus] = useState(null);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [mode, setMode] = useState('shows');
  const [daypart, setDaypart] = useState('');
  const [platform, setPlatform] = useState('');
  const [format, setFormat] = useState('');
  const [budget, setBudget] = useState('');
  const [sort, setSort] = useState('time');
  const portrait = PORTRAIT_POSTERS[String(source === 'bookmyshow' ? movieId : altId).toUpperCase()];
  const doomsday = cityCode === 'coimbatore' && (slug === 'avengers-doomsday' || altSlug === 'avengers-doomsday' ||
    [movieId, altId].some((id) => id === 'ET00439706' || DOOMSDAY_VARIANTS.some((variant) => variant.id === id)));

  // Pre-booking title fallback from slug if movie meta not returned
  const fallbackTitle = catalog.title || (slug
    ? slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    : 'Upcoming Movie');

  // Language lives in a ref so changing it never re-creates loadMovie
  // (which would otherwise loop through the effect below).
  const langRef = useRef('');
  // Cache per-platform responses so switching languages never re-fetches BMS
  // (avoids BMS Cloudflare rate-limits wiping out already-loaded shows).
  const bmsCacheRef = useRef(new Map());
  const districtCacheRef = useRef(new Map());

  const loadMovie = useCallback(async (date) => {
    setLoading(true);
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const selectedDate = date || (doomsday && today <= DOOMSDAY_PREMIERE ? DOOMSDAY_PREMIERE : null);
    try {
      const altSource = source === 'bookmyshow' ? 'district' : 'bookmyshow';
      const reqLang = langRef.current || null;
      const dateKey = selectedDate || '__default__';

      const fetchPlatform = async (src, id, s) => {
        if (src === 'bookmyshow') {
          const key = id + ':' + dateKey;
          const cached = bmsCacheRef.current.get(key);
          if (cached && ((cached.theaters || []).length > 0 || cached.movie)) {
            return { source: src, data: cached };
          }
          const r = await theaters(src, id, cityCode, { date: selectedDate, slug: s || null, language: null });
          const d = r.data || {};
          if ((d.theaters || []).length > 0 || (d.movie && !d.blocked)) {
            bmsCacheRef.current.set(key, d);
          }
          return { source: src, data: d };
        }
        const dKey = `${dateKey}:${reqLang || ''}`;
        const cached = districtCacheRef.current.get(dKey);
        if (cached) return { source: src, data: cached };
        const r = await theaters(src, id, cityCode, { date: selectedDate, slug: s || null, language: reqLang });
        const d = r.data || {};
        if (!d.blocked) districtCacheRef.current.set(dKey, d);
        return { source: src, data: d };
      };

      const attempts = [{ source, id: movieId, slug }, ...(altId ? [{ source: altSource, id: altId, slug: altSlug }] : [])];
      if (doomsday) for (const variant of DOOMSDAY_VARIANTS) {
        if (!attempts.some(({ id }) => id === variant.id)) attempts.push({ source: 'bookmyshow', id: variant.id, slug: 'avengers-doomsday' });
      }

      const settled = await Promise.all(attempts.map(async (attempt) => {
        try {
          const entry = await fetchPlatform(attempt.source, attempt.id, attempt.slug);
          const variant = DOOMSDAY_VARIANTS.find(({ id }) => id === attempt.id);
          if (!variant) return entry;
          const { data } = entry;
          return { ...entry, data: {
            ...data, languages: [variant.language],
            theaters: selectedDate && data.date && data.date !== selectedDate ? [] : (data.theaters || []).map((theatre) => ({
              ...theatre, sessions: theatre.sessions.map((session) => ({
                ...session, language: variant.language, format: variant.format, eventCode: session.eventCode || variant.id,
                bookingUrl: doomsdayBooking(variant, selectedDate || data.date || today),
              })),
            })),
          }};
        } catch { return { source: attempt.source, data: null }; }
      }));
      const merged = mergePlatformPayloads(settled, cityCode);

      setMovie(merged.movie || doomsday ? {
        ...catalog,
        ...merged.movie,
        title: (doomsday ? catalog.title || 'Avengers: Doomsday' : merged.movie?.title) || fallbackTitle,
        poster_url: portrait || catalog.poster_url || merged.movie?.poster_url,
        fallback_poster_url: portrait ? catalog.poster_url || merged.movie?.poster_url : merged.movie?.poster_url,
      } : null);
      setTheaterList(merged.theaters);
      setSuggestions(merged.suggestions);
      setLanguages(doomsday ? [...new Set([...merged.languages, ...DOOMSDAY_VARIANTS.map((variant) => variant.language)])] : merged.languages);
      setShowDates(doomsday && today <= DOOMSDAY_PREMIERE ? [...new Set([...merged.showDates, DOOMSDAY_PREMIERE])].sort() : merged.showDates);
      setBlocked(merged.blocked);
      setNotListed(merged.notListed);
      setNote(merged.note);
      setStats(merged.stats);
      setBookingLinks(merged.bookingLinks);
      setActiveDate(selectedDate || merged.date || '');
    } catch (err) {
      toast.error('Failed to load showtimes');
    } finally {
      setLoading(false);
    }
  }, [source, movieId, cityCode, slug, altId, altSlug, catalog, fallbackTitle, portrait, doomsday]);

  useEffect(() => {
    loadMovie();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMovie]);

  useEffect(() => {
    telegram.status().then((r) => setTgStatus(r?.data || null)).catch(() => {});
  }, []);

  const pickLanguage = (lang, chosenFormat) => {
    const changed = langRef.current !== lang;
    langRef.current = lang;
    setLanguage(lang);
    setFormat(chosenFormat);
    setChooserOpen(false);
    if (changed && (source === 'district' || altId)) {
      loadMovie(activeDate || null);
    }
  };

  const languageOptions = useMemo(() => {
    const byLanguage = new Map(languages.map((item) => [item, new Map()]));
    for (const { sessions } of theaterList) for (const session of sessions) {
      if (!session.language || !session.format) continue;
      const name = [...byLanguage.keys()].find((item) => item.toLowerCase() === session.language.toLowerCase()) || session.language;
      if (!byLanguage.has(name)) byLanguage.set(name, new Map());
      byLanguage.get(name).set(formatKey(session.format), session.format);
    }
    if (doomsday) for (const variant of DOOMSDAY_VARIANTS) {
      if (!byLanguage.has(variant.language)) byLanguage.set(variant.language, new Map());
      byLanguage.get(variant.language).set(formatKey(variant.format), variant.format);
    }
    return [...byLanguage].map(([name, formats]) => [name, [...formats.values()]]);
  }, [theaterList, languages, doomsday]);

  useEffect(() => {
    if (!loading && movie && !hasAsked.current && (languageOptions.length > 1 || languageOptions.some(([, formats]) => formats.length > 1))) {
      hasAsked.current = true;
      setChooserOpen(true);
    }
  }, [languageOptions, loading, movie]);

  const cityLabel = prettyCity(cityCode);

  // Which ids the alert should watch: the platform that actually answered,
  // plus the other platform's id so openings on either side are caught.
  const alertSource = source;
  const alertMovieId = movieId;
  const alertAltId = altId || null;

  const openAlertModal = () => setShowAlertModal(true);

  const filters = useMemo(() => {
    const query = theaterQuery.trim().toLowerCase();
    const lang = language.trim().toLowerCase();
    const counts = Object.fromEntries(dayparts.map((part) => [part, 0]));
    const venues = [];
    for (const theater of theaterList) {
      if (selectedTheater && venueKey(theater.name, cityCode) !== venueKey(selectedTheater, cityCode)) continue;
      if (!selectedTheater && query && ![theater.name, theater.chain, theater.address].some((value) => String(value || '').toLowerCase().includes(query))) continue;
      const sessions = [];
      for (const session of theater.sessions) {
        if (lang && (session.language ? session.language.toLowerCase() !== lang : session.platform !== 'district')) continue;
        if (platform && session.platform !== platform) continue;
        if (format && formatKey(session.format) !== formatKey(format)) continue;
        if (budget && showPrice(session) > Number(budget)) continue;
        sessions.push(session);
      }
      const groups = groupShowtimes(sessions);
      for (const group of groups) {
        const part = showDaypart(group);
        if (part) counts[part]++;
      }
      const visible = sessions.filter((session) => !daypart || showDaypart(session) === daypart);
      if (visible.length) venues.push({ ...theater, sessions: visible });
    }
    const compare = sort === 'price' ? (a, b) => showPrice(a) - showPrice(b) || showMinutes(a) - showMinutes(b)
      : (a, b) => showMinutes(a) - showMinutes(b);
    for (const venue of venues) venue.sessions.sort(compare);
    venues.sort((a, b) => compare(a.sessions[0], b.sessions[0]));
    const shows = venues.flatMap((theater) => theater.sessions.map((session) => showDetails(session, theater, bookingLinks))).sort(compare);
    const seen = new Set();
    const seatShows = shows.filter((show) => {
      const key = showtimeKey(show);
      if (!show.sid || show.avail === 0 || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const showCount = venues.reduce((count, theatre) => count + groupShowtimes(theatre.sessions).length, 0);
    return { venues, showCount, seatShows, counts };
  }, [theaterList, theaterQuery, selectedTheater, cityCode, language, platform, format, budget, daypart, sort, bookingLinks]);

  if (loading && !movie && !notListed) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-accent-500 border-t-transparent rounded-full animate-spin mb-4 mx-auto"></div>
          <p className="text-white/50 text-sm">Fetching live showtimes…</p>
        </div>
      </div>
    );
  }

  // Not listed yet or pre-booking hasn't opened (e.g. Avengers: Doomsday at Cinepolis)
  if (!movie && (notListed || blocked)) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="glass-panel p-8 sm:p-12 text-center rounded-4xl max-w-lg w-full border border-accent-500/30"
        >
          {portrait || catalog.poster_url ? <div className="mx-auto mb-5 w-32">
            <MoviePoster movie={{ ...catalog, poster_url: portrait || catalog.poster_url, fallback_poster_url: catalog.poster_url }} />
          </div> : <div className="w-16 h-16 rounded-3xl bg-accent-500/20 text-accent-400 flex items-center justify-center mx-auto mb-5 shadow-neon">
            <Bell size={32} />
          </div>}
          <span className="badge bg-accent-500/20 text-accent-400 border-accent-500/40 text-xs mb-3">
            {blocked ? 'BookMyShow Rate-Limited — Retry Soon' : 'Pre-Booking Not Started Yet'}
          </span>
          <h2 className="text-2xl font-bold text-white font-display mb-2">
            {fallbackTitle}
          </h2>
          <p className="text-white/60 text-sm leading-relaxed mb-6">
            {note || (blocked
              ? 'BookMyShow is temporarily limiting requests from our servers. It usually clears within a minute — set an alert and we keep watching for you.'
              : `Tickets haven't opened yet for this movie in ${cityLabel || 'your city'}. Set an alert and we'll ping you on Telegram the exact minute booking opens!`)}
          </p>

          <div className="space-y-3 text-left bg-white/5 p-5 rounded-2xl border border-white/10 mb-6">
            <p className="text-xs font-semibold text-white/50 uppercase tracking-wider">
              What happens next
            </p>
            <ol className="space-y-2 text-sm text-white/70">
              <li className="flex gap-2.5">
                <span className="text-accent-400 font-bold">1</span>
                Choose your theatre and a date
              </li>
              <li className="flex gap-2.5">
                <span className="text-accent-400 font-bold">2</span>
                Connect Telegram so we can reach you
              </li>
              <li className="flex gap-2.5">
                <span className="text-accent-400 font-bold">3</span>
                We check BookMyShow and District for your selected theatre
              </li>
            </ol>
          </div>

          <div className="flex flex-col gap-3">
            <button
              onClick={openAlertModal}
              className="btn-primary w-full justify-center shadow-neon"
            >
              <Bell size={18} /> Set Telegram Alert for This Movie
            </button>
            <button onClick={() => navigate(-1)} className="btn-outline justify-center">
              Go Back
            </button>
          </div>
        </motion.div>

        <AlertModal
          open={showAlertModal}
          onClose={() => setShowAlertModal(false)}
          tgStatus={tgStatus}
          refreshTg={() => telegram.status().then((r) => setTgStatus(r?.data || null)).catch(() => {})}
          initial={{
            movieTitle: fallbackTitle,
            cityCode,
            cityName: cityLabel,
            source: alertSource,
            sourceMovieId: alertMovieId,
            slug,
            altSourceMovieId: alertAltId,
          altSlug: altSlug || null,
            language: language || null,
            showDates,
            suggestions,
            theater: '',
          }}
        />
      </div>
    );
  }

  if (!movie) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="glass-panel p-10 text-center rounded-3xl">
          <Film size={56} className="mx-auto mb-5 text-white/20" />
          <h3 className="font-bold text-white mb-2">Movie not found</h3>
          <p className="text-white/50 text-sm">Please go back and select a movie.</p>
          <button onClick={() => navigate(-1)} className="mt-5 btn-outline">Go back</button>
        </div>
      </div>
    );
  }

  const visibleTheaters = filters.venues;
  const totalSessions = filters.showCount;
  const chosenVariant = doomsday && activeDate ? DOOMSDAY_VARIANTS.find((variant) =>
    variant.language === language && (!format || formatKey(variant.format) === formatKey(format))) : null;

  return (
    <div className="space-y-8 pb-10">
      <Link to="/#tracker" className="inline-flex items-center gap-2 pt-6 text-sm text-white/70 hover:text-white">
        <ArrowLeft size={16} /> All movies
      </Link>
      <section className="glass-panel grid grid-cols-[6rem_minmax(0,1fr)] gap-4 bg-gradient-to-br from-accent-500/10 via-transparent to-transparent p-4 sm:grid-cols-[10rem_minmax(0,1fr)] md:gap-7 md:p-7 lg:grid-cols-[12rem_minmax(0,1fr)_minmax(13rem,0.62fr)]">
        <MoviePoster key={movie.poster_url} movie={movie} />
        <div className="self-center">
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{movie.title}</h1>
          <p className="mt-2 text-sm text-white/65">Showtimes in {cityLabel}</p>
          <p className="mt-2 text-sm text-white/60">{[movie.censor, movie.language, movie.genre, movie.duration].filter(Boolean).join(' | ')}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={openAlertModal} className="btn-primary px-4 py-2.5 text-sm">
              <Bell size={16} /> Set booking alert
            </button>
            {bookingLinks.map((booking) => (
              <a key={booking.source} href={booking.source === 'bookmyshow' && chosenVariant ? doomsdayBooking(chosenVariant, activeDate) : booking.url}
                target="_blank" rel="noopener noreferrer" className="btn-outline px-4 py-2.5 text-sm">
                {booking.label} <ExternalLink size={14} />
              </a>
            ))}
          </div>
          <p className="mt-3 text-xs text-white/60">Alerts check BookMyShow and District for your selected theatre.</p>
        </div>
        <div className="col-span-2 self-center rounded-xl border border-white/10 bg-black/25 p-4 lg:col-span-1">
          <dl className="grid grid-cols-2 gap-3 border-b border-white/10 pb-3">
            <div><dt className="text-xs text-white/60">Theatres</dt><dd className="text-2xl font-bold">{stats?.cinemaCount ?? 0}</dd></div>
            <div><dt className="text-xs text-white/60">Showtimes</dt><dd className="text-2xl font-bold">{stats?.sessionCount ?? 0}</dd></div>
          </dl>
          <div className="mt-3 space-y-2 text-xs">
            {['bookmyshow', 'district'].map((platform) => (
              <div key={platform} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-white/80">{PLATFORM_LABEL[platform]}</span>
                <span className="text-white/55">{theaterList.some((venue) => venue.sources.includes(platform)) ? 'Shows listed' : 'No shows returned'}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {languageOptions.length > 0 && <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-outline px-4 py-2.5 text-sm" aria-haspopup="dialog" onClick={() => setChooserOpen(true)}>
          {[language, format].filter(Boolean).join(' · ') || 'Language & format'} <ChevronDown size={15} />
        </button>
        {chooserOpen && <ShowtimeChooser options={languageOptions} onPick={pickLanguage} onClose={() => setChooserOpen(false)} />}
      </div>}

          {/* Date selector */}
          {showDates.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
              <label className="text-xs font-semibold text-white/40 uppercase tracking-wider mb-3 block">
                Show date
              </label>
              <div className="flex gap-2.5 overflow-x-auto pb-2 -mx-1 px-1">
                {showDates.map((d) => {
                  const active = d === activeDate;
                  const dt = new Date(`${d}T00:00:00`);
                  return (
                    <button
                      key={d}
                      onClick={() => loadMovie(d)}
                      disabled={loading}
                      aria-pressed={active}
                      className={`flex-shrink-0 px-5 py-3 rounded-2xl text-sm font-bold transition-all duration-300 border ${
                        active
                          ? 'bg-gradient-to-r from-accent-500 to-cinema-600 text-white border-transparent shadow-neon'
                          : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="block text-[10px] uppercase tracking-wider opacity-70">
                        {dt.toLocaleDateString('en-IN', { weekday: 'short' })}
                      </span>
                      <span className="block">
                        {dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* Your theatre — suggested dropdown */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
            <div>
              <label className="text-xs font-semibold text-white/40 uppercase tracking-wider mb-2 block">
                Your theatre
              </label>
              <TheaterSelect
                options={[...suggestions, ...theaterList]}
                value={selectedTheater}
                onChange={setSelectedTheater}
                onQuery={setTheaterQuery}
                cityLabel={cityLabel}
              />
              <p className="text-[11px] text-white/40 mt-2">
                {suggestions.length
                  ? `${suggestions.length} theatre${suggestions.length !== 1 ? 's' : ''} showing this movie in ${cityLabel || 'your city'} — pick yours to filter, or leave blank for all.`
                  : 'Pick a theatre to filter, or leave blank to see everything.'}
              </p>
            </div>

            <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <aside className="glass-panel space-y-4 p-4 lg:sticky lg:top-20" aria-label="Showtime filters">
              <div className="flex flex-wrap items-center gap-2 lg:grid" aria-label="Showtime view">
                {[['shows', 'All shows', Calendar], ['seats', 'Best seats', Armchair]].map(([key, label, Icon]) => (
                  <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}
                    className={(mode === key ? 'btn-primary' : 'btn-outline') + ' px-3 py-2 text-sm'}>
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2" aria-label="Time of day">
                {['', ...dayparts].map((part) => <button key={part} type="button" aria-pressed={daypart === part}
                  onClick={() => setDaypart(part)} className={'rounded-full border px-3 py-1.5 text-xs font-semibold ' +
                    (daypart === part ? 'border-accent-400/60 bg-accent-500/20 text-white' : 'border-white/15 bg-white/5 text-white/70 hover:text-white')}>
                  {part ? `${part} · ${filters.counts[part]}` : 'Any time'}
                </button>)}
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3 sm:grid-cols-4 lg:grid-cols-1">
                {[
                  ['Platform', platform, setPlatform, [['', 'Both platforms'], ...Object.entries(PLATFORM_LABEL)]],
                  ['Ticket budget', budget, setBudget, [['', 'Any price'], ...[100, 150, 200, 300, 500].map((price) => [String(price), 'Up to ₹' + price])]],
                  ['Sort by', sort, setSort, [['time', 'Earliest show'], ['price', 'Lowest listed price']]],
                ].map(([label, value, update, options]) => <label key={label} className="min-w-0 text-xs font-semibold text-white/65">
                  {label}
                  <select className="glass-input mt-1.5 px-2 py-2 text-sm" value={value} onChange={(event) => update(event.target.value)}>
                    {options.map(([key, option]) => <option key={key} value={key}>{option}</option>)}
                  </select>
                </label>)}
              </div>
            </aside>

            <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-bold text-lg font-display">
                {mode === 'seats' ? 'Seat finder' : 'Showtimes'} {loading && <span className="text-white/40 text-sm font-normal">…updating</span>}
              </h2>
              <p className="text-xs text-white/40">
                {visibleTheaters.length} theatre{visibleTheaters.length !== 1 ? 's' : ''} · {totalSessions} shows
              </p>
            </div>

            {loading ? <p role="status" className="text-sm text-white/65">Loading showtimes…</p> : theaterList.length === 0 ? (
              /* Missing your theatre? It hasn't opened yet — offer the alert flow. */
              <div className="glass-panel p-8 sm:p-10 text-center rounded-3xl border border-accent-500/30">
                <div className="w-14 h-14 rounded-2xl bg-accent-500/15 text-accent-400 flex items-center justify-center mx-auto mb-4 shadow-neon">
                  <Bell size={26} />
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-white font-display mb-2">
                  {selectedTheater
                    ? `${selectedTheater} hasn't opened bookings yet`
                    : "Bookings aren't open yet"}
                </h3>
                <p className="text-white/60 text-sm max-w-lg mx-auto mb-2">
                  Missing your theatre? Don't worry —{' '}
                  {note || "we couldn't find live shows here right now."}
                </p>
                <p className="text-white/50 text-sm max-w-lg mx-auto mb-6">
                  Choose your theatre, a date and confirm — we'll check every minute and message your
                  Telegram the second tickets go live.
                </p>
                <button
                  onClick={openAlertModal}
                  className="btn-primary justify-center shadow-neon mx-auto"
                >
                  <Bell size={18} /> Click here to set an alert
                </button>
              </div>
            ) : visibleTheaters.length === 0 ? (
              <div className="glass-panel p-10 text-center rounded-3xl">
                <SlidersHorizontal size={28} className="mx-auto mb-4 text-white/40" />
                <h3 className="font-bold text-white mb-2">No showtimes match these filters</h3>
                <p className="text-white/50 text-sm mb-5">
                  Try a different show date, language or set of filters.
                </p>
                <button onClick={() => {
                  setSelectedTheater(''); setTheaterQuery(''); setDaypart(''); setPlatform(''); setBudget('');
                  pickLanguage('', '');
                }} className="btn-outline justify-center mx-auto">
                  Clear filters
                </button>
              </div>
            ) : mode === 'seats' ? <BestSeats shows={filters.seatShows} /> : (
              <div className="space-y-4">
                {visibleTheaters.map((t, i) => (
                  <TheaterCard key={t.sources[0] + ':' + (t.id || i)} theater={t} bookingLinks={bookingLinks} />
                ))}
              </div>
            )}

            </div>
            </div>

            {/* Alert Button */}
            <button
              onClick={openAlertModal}
              className="btn-primary w-full py-4 text-base justify-center shadow-neon mt-2"
            >
              <Bell size={20} />
              Alert me on Telegram for {movie.title}
              {selectedTheater ? ` @ ${selectedTheater}` : ''}
            </button>
          </motion.div>

      <AlertModal
        open={showAlertModal}
        onClose={() => setShowAlertModal(false)}
        tgStatus={tgStatus}
        refreshTg={() => telegram.status().then((r) => setTgStatus(r?.data || null)).catch(() => {})}
        initial={{
          movieTitle: movie.title || fallbackTitle,
          cityCode,
          cityName: cityLabel,
          source: alertSource,
          sourceMovieId: alertMovieId,
          slug,
          altSourceMovieId: alertAltId,
          altSlug: altSlug || null,
          language: language || null,
          showDates,
          suggestions,
          theater: selectedTheater,
        }}
      />
    </div>
  );
}

function ShowtimeChooser({ options, onPick, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return <dialog ref={dialogRef} onCancel={onClose} aria-labelledby="showtime-chooser-title"
    className="m-auto max-h-[85dvh] w-[min(92vw,28rem)] overflow-auto rounded-2xl border border-white/15 bg-[#17171e] p-5 text-white backdrop:bg-black/75 sm:p-6">
    <div className="flex items-start justify-between gap-3">
      <h2 id="showtime-chooser-title" className="text-xl font-bold">Select language and format</h2>
      <button type="button" aria-label="Close language and format" onClick={onClose} className="rounded-lg border border-white/15 p-2"><X size={16} /></button>
    </div>
    {options.map(([name, formats]) => <section key={name} className="mt-4 border-t border-white/10 pt-3">
      <h3 className="mb-2 text-sm font-semibold text-white/75">{name}</h3>
      <div className="flex flex-wrap gap-2">
        {(formats.length ? formats : ['']).map((item) => <button key={item} type="button"
          aria-label={item ? name + ' · ' + item : name} onClick={() => onPick(name, item)} className="btn-outline px-3 py-2 text-sm">
          {item || 'All formats'}
        </button>)}
      </div>
    </section>)}
    <button type="button" className="mt-5 w-full rounded-xl bg-accent-500/15 px-4 py-2 text-sm font-semibold text-accent-200"
      onClick={() => onPick('', '')}>Show all languages and formats</button>
  </dialog>;
}

function MoviePoster({ movie }) {
  const [poster, setPoster] = useState(movie.poster_url);
  return (
    <div className="relative mx-auto grid aspect-[2/3] w-full place-items-center overflow-hidden rounded-xl border border-white/15 bg-black/35">
      {poster ? <img src={poster} alt={movie.title + ' poster'} className="absolute inset-0 h-full w-full object-contain"
        fetchPriority="high" decoding="async" referrerPolicy="no-referrer"
        onError={() => setPoster(poster === movie.fallback_poster_url ? null : movie.fallback_poster_url)} />
        : <Film size={44} className="text-white/30" aria-label="Poster unavailable" />}
    </div>
  );
}

function TheaterCard({ theater, bookingLinks }) {
  const [show, setShow] = useState(null);
  const [choice, setChoice] = useState(null);
  const groups = groupShowtimes(theater.sessions);
  const viewSeats = (session) => {
    setChoice(null);
    setShow(showDetails(session, theater, bookingLinks));
  };
  return (
    <article className="glass-panel overflow-hidden rounded-2xl">
      <header className="flex items-start gap-3 border-b border-white/10 bg-white/[0.025] px-4 py-4 sm:px-5">
        <div className="w-10 h-10 rounded-2xl bg-accent-500/15 text-accent-400 flex items-center justify-center flex-shrink-0">
          <Building2 size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-white leading-tight">{theater.name}</h3>
          </div>
          {theater.address && (
            <p className="text-xs text-white/40 mt-1 flex items-start gap-1">
              <MapPin size={11} className="mt-0.5 flex-shrink-0" />
              <span className="line-clamp-2">{theater.address}</span>
            </p>
          )}
        </div>
        <span className="shrink-0 rounded-full border border-white/15 px-2.5 py-1 text-xs text-white/70">
          {groups.length} {groups.length === 1 ? 'show' : 'shows'}
        </span>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-3 p-4 sm:p-5">
        {groups.map((group) => {
          const { key, time, options } = group;
          const daypart = showDaypart(group);
          const soldOut = options.every((option) => option.avail === 0);
          const price = Math.min(...options.filter((option) => option.avail !== 0).map(showPrice));
          return <button key={key} type="button"
            onClick={() => options.length === 1 ? viewSeats(options[0]) : setChoice(group)}
            className={'group flex min-w-0 flex-col rounded-2xl border p-3 text-left outline-offset-2 transition-[background-color,border-color,box-shadow] focus-visible:outline focus-visible:outline-accent-300 motion-safe:transition-all motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98] ' +
              (soldOut ? 'border-white/10 bg-white/[0.025] hover:border-white/25' : 'border-accent-400/25 bg-gradient-to-br from-accent-500/[0.14] to-white/[0.025] hover:border-accent-400/60 hover:shadow-lg hover:shadow-accent-500/10')}>
            <span className="flex w-full items-center justify-between gap-1">
              <span className="text-base font-bold tabular-nums">{time || 'Time pending'}</span>
              <ArrowUpRight size={14} className="shrink-0 text-white/50 group-hover:text-white motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" />
            </span>
            <span className="mt-1 flex w-full flex-wrap items-baseline justify-between gap-x-2 text-xs font-semibold">
              {daypart && <span className="text-white/60">{daypart}</span>}
              {soldOut ? <span className="text-white/60">Sold out</span> :
                Number.isFinite(price) ? <span className="text-accent-200">From ₹{price}</span> : <span className="text-white/65">View seats</span>}
            </span>
            <span className="mt-2 block w-full space-y-1 border-t border-white/10 pt-2 text-[11px]">
              {options.map((session, index) => <span key={session.sid ? showtimeKey(session) : index}
                className="flex flex-wrap items-baseline justify-between gap-x-1">
                <span className={session.platform === 'bookmyshow' ? 'text-blue-200' : 'text-purple-200'}>
                  {PLATFORM_SHORT[session.platform]}
                  {options.some((other) => other !== session && other.platform === session.platform) &&
                    ' · ' + (session.audi || session.format || session.language || (index + 1))}
                </span>
                <span className={session.avail > 0 ? 'font-semibold text-emerald-300' : 'text-white/60'}>{seatCount(session)}</span>
              </span>)}
            </span>
          </button>;
        })}
      </div>
      {choice && <ShowtimePlatforms group={choice} theater={theater} onPick={viewSeats} onClose={() => setChoice(null)} />}
      {show && <SeatViewer key={showtimeKey(show)} show={show} onClose={() => setShow(null)} />}
    </article>
  );
}

function ShowtimePlatforms({ group, theater, onPick, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={dialogRef} onCancel={onClose} aria-label={group.time + ' booking options'}
    className="m-auto max-h-[85dvh] w-[min(92vw,28rem)] overflow-auto rounded-2xl border border-white/15 bg-[#17171e] p-5 text-white backdrop:bg-black/75">
    <header className="mb-4 flex items-start justify-between gap-3">
      <div><h2 className="text-xl font-bold">{group.time}</h2><p className="mt-1 text-sm text-white/65">{theater.name}</p></div>
      <button type="button" aria-label="Close booking options" onClick={onClose} className="rounded-lg border border-white/15 p-2"><X size={16} /></button>
    </header>
    <div className="space-y-2">
      {group.options.map((session, index) => <button key={session.sid ? showtimeKey(session) : index} type="button"
        onClick={() => onPick(session)} className="w-full rounded-xl border border-white/15 bg-white/5 p-3 text-left hover:border-accent-400/65">
        <span className="flex items-center justify-between gap-2 font-semibold">{PLATFORM_LABEL[session.platform]} <ArrowUpRight size={16} /></span>
        <span className="mt-1 block text-xs leading-relaxed text-white/65">
          {[session.language, session.format, session.audi,
            Number.isFinite(showPrice(session)) && 'From ₹' + session.price,
            seatCount(session)].filter(Boolean).join(' · ')}
        </span>
      </button>)}
    </div>
  </dialog>;
}
