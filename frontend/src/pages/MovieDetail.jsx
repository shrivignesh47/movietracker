import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Bell, Film,
  ExternalLink, SlidersHorizontal, X
} from 'lucide-react';
import { movies, theaters, telegram } from '../api';
import { districtMatch, formatKey } from '../districtSeatFallback';
import useFilmInfo, { districtFilm } from '../filmInfo';
import FilmReviews, { FilmRating } from '../components/FilmReviews';
import { matchMovie, openMovie, venueKey } from '../movieNavigation';
import TheaterSelect from '../components/TheaterSelect';
import AlertModal from '../components/AlertModal';
import BestSeats, { CardSkeleton } from '../components/BestSeats';
import {
  dayparts, groupShowtimes, showDaypart, showMinutes, showPrice, showtimeKey,
  startingSoon, todayISO,
} from '../showtimeFilters';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';

const prettyCity = (code) =>
  code ? code.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';

const normTheaterName = (s) =>
  String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const PLATFORM_LABEL = { bookmyshow: 'BookMyShow', district: 'District' };
const PLATFORM_HOME = { bookmyshow: 'https://in.bookmyshow.com/', district: 'https://www.district.in/movies' };
const PORTRAIT_POSTERS = {
  ET00519986: 'https://assets-in.bmscdn.com/iedb/movies/images/mobile/thumbnail/xlarge/makkal-kaavalan-et00519986-1796282982.jpg',
};
const DOOMSDAY_PREMIERE = '2026-12-17';
const DOOMSDAY_VARIANTS = [
  { id: 'ET00526306', language: 'English', format: 'MS-Infinity Vision 3D' },
  { id: 'ET00526312', language: 'Tamil', format: 'MS-Infinity Vision 3D' },
];
const doomsdayBooking = (variant, date, singleFormat) =>
  'https://in.bookmyshow.com/movies/coimbatore/avengers-doomsday/buytickets/' +
  variant.id + '/' + date.replaceAll('-', '') + '?etCodes=' + (singleFormat ? variant.id : '*') +
  '&language=' + variant.language.toLowerCase() + '&refEventCode=' + variant.id;

function showDetails(session, theater, bookingLinks) {
  return {
    ...session, theatre: theater.name, theatreIcon: theater.icon, platformLabel: PLATFORM_LABEL[session.platform],
    url: session.bookingUrl || bookingLinks.find((item) => item.source === session.platform)?.url || PLATFORM_HOME[session.platform],
  };
}

export function mergePlatformPayloads(entries, city, selectedDate) {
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
          trailer: mergedMovie.trailer || data.movie.trailer,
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
  const providerVenues = new Map();
  const mergedTheaters = [];
  for (const { source, data } of valid) {
    for (const t of data.theaters || []) {
      const key = venueKey(t.name, city) || `${source}:${t.id}`;
      const taggedSessions = (t.sessions || []).map((s) => {
        const raw = source === 'district' && typeof s.iso === 'string' ? s.iso : '';
        const utc = raw && new Date(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : raw + 'Z');
        const reportedDate = s.date || (utc && Number.isFinite(utc.getTime()) ? todayISO(utc) : null);
        return {
          ...s, platform: source, bookingUrl: s.bookingUrl || data.movie?.bookable_url,
          eventCode: s.eventCode || (data.allFormats ? null : data.movie?.source_movie_id),
          venueCode: s.venueCode ?? (String(t.id || '').startsWith('bms_') ? null : t.id),
          date: reportedDate || (selectedDate ? null : data.date),
          movieTitle: data.movie?.title, city,
        };
      }).filter((s) => !selectedDate || s.date === selectedDate);
      if (!taggedSessions.length) continue;
      const providerVenue = t.id == null || t.id === '' ? null : JSON.stringify([source, String(t.id)]);
      const existing = (providerVenue && providerVenues.get(providerVenue)) || theaterMap.get(key);
      if (existing) {
        theaterMap.set(key, existing);
        if (providerVenue) providerVenues.set(providerVenue, existing);
        if (!existing.sources.includes(source)) existing.sources.push(source);
        existing.sessions.push(...taggedSessions);
        if (!existing.address && t.address) existing.address = t.address;
        if (!existing.chain && t.chain) existing.chain = t.chain;
        if (!existing.icon && t.icon) existing.icon = t.icon;
        if (existing.distance == null && t.distance != null) existing.distance = t.distance;
      } else {
        const entry = {
          ...t,
          sources: [source],
          sessions: taggedSessions,
        };
        theaterMap.set(key, entry);
        if (providerVenue) providerVenues.set(providerVenue, entry);
        mergedTheaters.push(entry);
      }
    }
  }

  for (const theater of mergedTheaters) {
    theater.sessions = theater.sessions.map((session) => {
      const match = districtMatch(session, theater.sessions);
      return match ? { ...session, districtMatch: match } : session;
    });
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
  const requestedDate = searchParams.get('date') || '';
  const listingDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : '';
  const listingLanguage = searchParams.get('language') || '';
  const listingWindow = dayparts.find((part) => part.toLowerCase() === searchParams.get('time_window')) || '';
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
      if (legacy && movie?.slug && cityCode && !listingDate) {
        openMovie(navigate, cityCode, movie, { replace: true });
        return;
      }
      setResult({ key: routeKey, movie });
    }
    resolve();
    return () => { active = false; };
  }, [routeKey, legacy, cityCode, market, listing, slug, state, navigate, searchParams, listingDate]);

  if (result?.key !== routeKey) return <p className="py-20 text-center" role="status">Finding the movie on both platforms...</p>;
  if (!result.movie?.source_movie_id) return <div className="py-16 text-center">
    <p>Could not find this movie in {prettyCity(cityCode)}.</p>
    <Link to="/#tracker" className="btn-outline mt-4">Browse movies</Link>
  </div>;
  return <MovieListings key={routeKey} catalog={result.movie} cityCode={cityCode}
    listingDate={listingDate} listingLanguage={listingLanguage} listingWindow={listingWindow} />;
}

function MovieListings({ catalog, cityCode, listingDate, listingLanguage, listingWindow }) {
  const navigate = useNavigate();
  const { source, source_movie_id: movieId, slug, alt_movie_id: altId, alt_slug: altSlug } = catalog;

  const [movie, setMovie] = useState(null);
  const [theaterList, setTheaterList] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [showDates, setShowDates] = useState([]);
  const [activeDate, setActiveDate] = useState(listingDate);
  const [blocked, setBlocked] = useState(false);
  const [notListed, setNotListed] = useState(false);
  const [note, setNote] = useState('');
  const [bookingLinks, setBookingLinks] = useState([]);
  const [selectedTheater, setSelectedTheater] = useState('');
  const [theaterQuery, setTheaterQuery] = useState('');
  const [searchReset, setSearchReset] = useState(0);
  const [language, setLanguage] = useState(listingLanguage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tgStatus, setTgStatus] = useState(null);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const listed = { source_movie_id: movieId, slug, alt_movie_id: altId, alt_slug: altSlug };
  const film = districtFilm(listed);
  const info = useFilmInfo([listed])(listed);
  const [alertTheater, setAlertTheater] = useState('');
  const [daypart, setDaypart] = useState(listingWindow);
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
  const langRef = useRef(listingLanguage);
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
            ...data, languages: data.languages?.length ? data.languages : [variant.language],
            theaters: selectedDate && data.date && data.date !== selectedDate ? [] : (data.theaters || []).map((theatre) => ({
              ...theatre, sessions: theatre.sessions.map((session) => ({
                ...session, language: session.language || variant.language,
                bookingUrl: session.bookingUrl || data.movie?.bookable_url ||
                  doomsdayBooking(variant, selectedDate || data.date || today, !data.allFormats),
              })),
            })),
          }};
        } catch { return { source: attempt.source, data: null }; }
      }));
      const merged = mergePlatformPayloads(settled, cityCode, selectedDate);

      setMovie(merged.movie || doomsday ? {
        ...catalog,
        ...merged.movie,
        slug,
        title: (doomsday ? catalog.title || 'Avengers: Doomsday' : merged.movie?.title) || fallbackTitle,
        poster_url: portrait || catalog.poster_url || merged.movie?.poster_url,
        fallback_poster_url: portrait ? catalog.poster_url || merged.movie?.poster_url : merged.movie?.poster_url,
        trailer: merged.movie?.trailer || catalog.trailer,
      } : null);
      setTheaterList(merged.theaters);
      setSuggestions(merged.suggestions);
      setLanguages(doomsday ? [...new Set([...merged.languages, ...DOOMSDAY_VARIANTS.map((variant) => variant.language)])] : merged.languages);
      setShowDates(doomsday && today <= DOOMSDAY_PREMIERE ? [...new Set([...merged.showDates, DOOMSDAY_PREMIERE])].sort() : merged.showDates);
      setBlocked(merged.blocked);
      setNotListed(merged.notListed);
      setNote(merged.note);
      setBookingLinks(merged.bookingLinks);
      setActiveDate(selectedDate || merged.date || '');
    } catch (err) {
      toast.error('Failed to load showtimes');
    } finally {
      setLoading(false);
    }
  }, [source, movieId, cityCode, slug, altId, altSlug, catalog, fallbackTitle, portrait, doomsday]);

  useEffect(() => {
    loadMovie(listingDate || null);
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

  const cityLabel = prettyCity(cityCode);

  // Which ids the alert should watch: the platform that actually answered,
  // plus the other platform's id so openings on either side are caught.
  const alertSource = source;
  const alertMovieId = movieId;
  const alertAltId = altId || null;

  // Accepts an optional theatre name (from a card's "Set alert"); a click event
  // means the generic alert button, which keeps the page-level theatre filter.
  const openAlertModal = (arg) => {
    setAlertTheater(typeof arg === 'string' ? arg : '');
    setShowAlertModal(true);
  };

  const filters = useMemo(() => {
    const query = theaterQuery.trim().toLowerCase();
    const lang = language.trim().toLowerCase();
    const counts = Object.fromEntries(dayparts.map((part) => [part, 0]));
    // "Starting soon" only means something while looking at today's date.
    const showToday = !activeDate || activeDate === todayISO();
    let soonCount = 0;
    let visibleShowCount = 0;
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
        if (showToday && group.options.some((option) => startingSoon(option))) soonCount++;
      }
      const visible = sessions.filter((session) => !daypart ||
        (daypart === 'soon' ? showToday && startingSoon(session) : showDaypart(session) === daypart));
      if (visible.length) {
        venues.push({ ...theater, sessions: visible });
        visibleShowCount += daypart ? groupShowtimes(visible).length : groups.length;
      }
    }
    const compare = sort === 'price' ? (a, b) => showPrice(a) - showPrice(b) || showMinutes(a) - showMinutes(b)
      : (a, b) => showMinutes(a) - showMinutes(b);
    for (const venue of venues) venue.sessions.sort(compare);
    venues.sort((a, b) => compare(a.sessions[0], b.sessions[0]));
    const shows = venues.flatMap((theater) => theater.sessions.map((session) => showDetails(session, theater, bookingLinks))).sort(compare);
    const seen = new Set();
    const seatShows = shows.filter((show) => {
      const key = showtimeKey(show);
      if (!show.sid) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { venues, seatShows, counts, soonCount, visibleShowCount };
  }, [theaterList, theaterQuery, selectedTheater, cityCode, language, platform, format, budget, daypart, sort, bookingLinks, activeDate]);

  // Format choices for the "Special formats" pill — every format this movie lists.
  const rawFormats = [...new Set(languageOptions.flatMap(([, list]) => list))];
  const formatOptions = [['', 'Any'],
    ...(format && !rawFormats.includes(format) ? [...rawFormats, format] : rawFormats).map((item) => [item, item])];
  // Show the "Starting soon" pill only when the page is on today's date.
  const showToday = !activeDate || activeDate === todayISO();

  if (loading && !movie && !notListed) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, ease: 'easeOut' }}
          className="w-full max-w-lg space-y-4" role="status" aria-label="Fetching live showtimes">
          <div className="h-44 w-32 animate-pulse rounded-2xl bg-white/10" />
          <div className="h-5 w-2/3 animate-pulse rounded-full bg-white/10" />
          <div className="h-3 w-1/3 animate-pulse rounded-full bg-white/[0.06]" />
          <div className="space-y-2.5">
            <div className="h-16 animate-pulse rounded-2xl bg-white/[0.06]" />
            <div className="h-16 animate-pulse rounded-2xl bg-white/[0.06]" />
            <div className="h-16 animate-pulse rounded-2xl bg-white/[0.06]" />
          </div>
          <p className="text-white/50 text-sm">Fetching live showtimes…</p>
        </motion.div>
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
  const clearFilters = () => {
    setSelectedTheater(''); setTheaterQuery(''); setSearchReset((value) => value + 1); setDaypart(''); setPlatform(''); setBudget(''); setSort('time');
    pickLanguage('', '');
  };
  // A format stays chosen only while the new language still has it.
  const chooseLanguage = (name) => pickLanguage(name, !name || languageOptions.find(([item]) => item === name)?.[1]
    .some((item) => formatKey(item) === formatKey(format)) ? format : '');
  const filterGroups = [
    ['Time', daypart, setDaypart, [['', 'Any time'], ...(showToday ? [['soon', 'Starting soon', filters.soonCount]] : []),
      ...dayparts.map((part) => [part, part, filters.counts[part]])]],
    ['Language', language, chooseLanguage, [['', 'Any'], ...languageOptions.map(([name]) => [name, name])]],
    ['Format', format, setFormat, formatOptions],
    ['Price per ticket', budget, setBudget, [['', 'Any'], ...[100, 150, 200, 300, 500].map((price) => [String(price), 'Up to ₹' + price])]],
    ['Book on', platform, setPlatform, [['', 'Any'], ...Object.entries(PLATFORM_LABEL)]],
    ['Sort by', sort, setSort, [['time', 'Earliest first'], ['price', 'Lowest price']]],
  ];
  const activeFilters = filterGroups.flatMap(([, value, update, options]) => {
    if (!value || value === 'time') return [];
    return [[options.find(([key]) => key === value)?.[1] ?? value, () => update(options === filterGroups[5][3] ? 'time' : '')]];
  });
  const chosenVariant = doomsday && activeDate ? DOOMSDAY_VARIANTS.find((variant) =>
    variant.language === language && (!format || formatKey(variant.format) === formatKey(format))) : null;

  return (
    <div className="pb-10">
      <Link to="/" className="inline-flex items-center gap-2 pt-4 text-sm text-white/70 hover:text-white">
        <ArrowLeft size={16} /> All movies
      </Link>
      <section className="mt-3 grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-4 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6">
        <MoviePoster key={movie.poster_url} movie={movie} />
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">{movie.title}</h1>
          <p className="mt-1 text-sm text-white/65">{[movie.censor, movie.duration, movie.genre].filter(Boolean).join(' · ')}</p>
          {info?.rating && <a href="#reviews" className="mt-1.5 inline-flex items-center gap-2 text-sm text-white/70 hover:text-white">
            <FilmRating info={info} /> from {info.critics} {info.critics === 1 ? 'critic' : 'critics'}
          </a>}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <button type="button" onClick={openAlertModal} className="btn-outline rounded-full px-3.5 py-1.5 text-sm">
              <Bell size={14} aria-hidden="true" /> Set alert
            </button>
            <span className="-ml-1 text-xs text-white/65">Telegram + email</span>
            {bookingLinks.map((booking) => (
              <a key={booking.source} href={booking.source === 'bookmyshow' && chosenVariant ? doomsdayBooking(chosenVariant, activeDate, Boolean(format)) : booking.url}
                target="_blank" rel="noopener noreferrer" className="hidden items-center gap-1 text-white/65 hover:text-white sm:inline-flex">
                {booking.label} <ExternalLink size={13} aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      </section>

          {/* Date selector */}
          {showDates.length > 0 && (
            <div role="group" aria-label="Show date" className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4">
              {showDates.map((d) => {
                const active = d === activeDate;
                const dt = new Date(`${d}T00:00:00`);
                return (
                  <button key={d} type="button" onClick={() => loadMovie(d)} disabled={loading} aria-pressed={active}
                    className={`min-w-[4rem] shrink-0 rounded-2xl border px-3 py-2 text-center transition-colors ${
                      active ? 'border-white bg-white text-dark-950' : 'border-white/10 bg-white/5 text-white/75 hover:border-white/30 hover:text-white'
                    }`}>
                    <span className="block text-[11px] font-semibold opacity-75">
                      {d === todayISO() ? 'Today' : dt.toLocaleDateString('en-IN', { weekday: 'short' })}
                    </span>
                    <span className="block text-sm font-bold">{dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                  </button>
                );
              })}
            </div>
          )}

          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-4 space-y-4">
            {/* One search box and one filter button */}
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 sm:max-w-sm">
                <TheaterSelect key={searchReset}
                  options={[...suggestions, ...theaterList]}
                  value={selectedTheater}
                  onChange={setSelectedTheater}
                  onQuery={setTheaterQuery}
                  cityLabel={cityLabel}
                  placeholder="Find a theatre"
                />
              </div>
              <button type="button" aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}
                className="btn-outline h-12 shrink-0 px-4 py-0 text-sm">
                <SlidersHorizontal size={16} aria-hidden="true" /> Filters
                {activeFilters.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-white px-1 text-xs font-bold text-dark-950">{activeFilters.length}</span>}
              </button>
            </div>
            {activeFilters.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Active filters">
              {activeFilters.map(([label, clear]) => <button key={label} type="button" onClick={clear}
                aria-label={'Remove filter ' + label} className="chip px-3 py-1.5 text-xs">{label} <X size={12} aria-hidden="true" /></button>)}
            </div>}
            {loading && <div className="h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className="progress-sweep h-full w-1/3 rounded-full bg-white/60" />
            </div>}
            {!loading && visibleTheaters.length > 0 && <p className="text-sm text-white/60">
              {filters.visibleShowCount} {filters.visibleShowCount === 1 ? 'showtime' : 'showtimes'} at {visibleTheaters.length}{' '}
              {visibleTheaters.length === 1 ? 'theatre' : 'theatres'} in {cityLabel}
            </p>}
            {/* Entrance: results slide up & fade when showtimes load */}
            <motion.div key={String(loading)}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              className="min-w-0 space-y-4">
            {loading ? <div role="status" aria-label="Loading showtimes" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div> : theaterList.length === 0 ? (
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
                <button onClick={clearFilters} className="btn-outline justify-center mx-auto">
                  Clear filters
                </button>
              </div>

            ) : <BestSeats shows={filters.seatShows} onAlert={openAlertModal} movie={info?.trailer ? { ...movie, fallback_trailer: info.trailer } : movie} />}

            </motion.div>

            <FilmReviews info={info} film={film} />

            {/* Alert Button */}
            <button
              onClick={openAlertModal}
              className="btn-outline w-full py-4 text-base justify-center mt-2"
            >
              <Bell size={20} />
              Alert me on Telegram and email for {movie.title}
              {selectedTheater ? ` @ ${selectedTheater}` : ''}
            </button>
          </motion.div>
      {filtersOpen && <FilterSheet groups={filterGroups} count={filters.visibleShowCount}
        onClear={clearFilters} onClose={() => setFiltersOpen(false)} />}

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
          languages,
          timeWindow: dayparts.includes(daypart) ? daypart.toLowerCase() : '',
          targetDate: activeDate,
          showDates,
          suggestions,
          theater: alertTheater || selectedTheater,
        }}
      />
    </div>
  );
}

function FilterSheet({ groups, count, onClear, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  return <dialog ref={dialogRef} onCancel={onClose} aria-labelledby="filter-sheet-title"
    onClick={(event) => { if (event.target === dialogRef.current) onClose(); }}
    className="mx-auto mb-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-hidden rounded-t-3xl border border-white/10 bg-[#131418] p-0 text-white backdrop:bg-black/70 sm:my-auto sm:max-w-lg sm:rounded-3xl">
    <div className="flex max-h-[88dvh] flex-col">
      <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
        <h2 id="filter-sheet-title" className="text-xl font-bold">Filters</h2>
        <button type="button" aria-label="Close filters" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-white/5 hover:bg-white/10"><X size={18} /></button>
      </header>
      <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5">
        {groups.map(([label, value, update, options]) => options.length > 1 && <fieldset key={label}>
          <legend className="mb-2 text-sm font-semibold text-white/80">{label}</legend>
          <div className="flex flex-wrap gap-2">
            {options.map(([key, option, total]) => <button key={key} type="button" aria-pressed={value === key} disabled={total === 0 && value !== key}
              onClick={() => update(key)} className={'chip ' + (value === key ? 'chip-on' : '')}>
              {option}{Number.isInteger(total) && <span className="tabular-nums opacity-60">{total}</span>}
            </button>)}
          </div>
        </fieldset>)}
      </div>
      <footer className="flex gap-3 border-t border-white/10 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <button type="button" onClick={onClear} className="btn-outline px-5 py-3 text-sm">Clear</button>
        <button type="button" onClick={onClose} className="btn-primary flex-1 py-3 text-sm">
          {count ? `Show ${count} ${count === 1 ? 'showtime' : 'showtimes'}` : 'No showtimes match'}
        </button>
      </footer>
    </div>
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
