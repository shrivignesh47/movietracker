import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X, Bell, Calendar, Send, CheckCircle, RefreshCw,
  ExternalLink, Sparkles, Bot, Film
} from 'lucide-react';
import { alerts, telegram, movies as fetchCityMovies, theaters as fetchTheaters } from '../api';
import TheaterSelect from './TheaterSelect';
import CitySearch from './CitySearch';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';

const cityMoviesCache = new Map();
const cityTheatersCache = new Map();

// Persisted city-wide theatre unions (per city, {at, list}) so the list keeps
// accumulating across reloads/sessions — listings rotate, one sweep is rarely
// the full picture.
const CITY_THEATERS_LS = 'mt_city_theaters_v1';
try {
  const raw = localStorage.getItem(CITY_THEATERS_LS);
  if (raw) {
    for (const [k, v] of Object.entries(JSON.parse(raw) || {})) {
      if (!cityTheatersCache.has(k) && Array.isArray(v?.list)) cityTheatersCache.set(k, v);
    }
  }
} catch { /* ignore corrupt storage */ }
const persistCityTheaters = () => {
  try {
    const newest = [...cityTheatersCache.entries()]
      .sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0))
      .slice(0, 12);
    localStorage.setItem(CITY_THEATERS_LS, JSON.stringify(Object.fromEntries(newest)));
  } catch { /* storage full/blocked — keep in-memory cache only */ }
};

/** Evenly spaced picks across a pool — different runs sample different movies. */
const spreadPicks = (pool, count) => {
  if (!pool.length || count <= 0) return [];
  const step = pool.length <= count ? 1 : Math.ceil(pool.length / count);
  const picks = [];
  for (let i = 0; i < pool.length && picks.length < count; i += step) {
    picks.push(pool[i]);
  }
  return picks;
};

// Cities whose movie snapshot already got one thin-list retry this session.
const retriedLists = new Set();

const normTitle = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const normTheater = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Deduped union of suggestion lists — movie's own theatres first, then the
 * city-wide ones. Near-duplicates across platforms collapse in two passes:
 *  1. exact / bidirectional-containment on the normalized string (the same
 *     rule as the alert matcher), and
 *  2. token-set subset — catches the pairs where the extra address tokens sit
 *     MID-string so containment fails: "PVR: Brookefields Mall, Coimbatore"
 *     vs "PVR Brookefields Mall, Krishnaswamy Road, Coimbatore".
 * The token pass needs ≥4 tokens on the short side and a strict superset so
 * genuinely different branches ("X: Area A, City" vs "X: Area B, City") and
 * short chain names never collapse into one.
 */
const mergeSuggestions = (...lists) => {
  const out = [];
  const tokens = (s) => s.split(' ').filter(Boolean);
  for (const list of lists) {
    for (const s of list || []) {
      if (!s || !s.name) continue;
      const n = normTheater(s.name);
      const toks = tokens(n);
      const dup = out.some((o) => {
        const on = normTheater(o.name);
        if (on === n) return true;
        if (n.length > 3 && on.length > 3 && (on.includes(n) || n.includes(on))) return true;
        const otoks = tokens(on);
        const [a, b] = toks.length <= otoks.length ? [toks, otoks] : [otoks, toks];
        if (a.length >= 4 && b.length > a.length) {
          const setB = new Set(b);
          if (a.every((t) => setB.has(t))) return true;
        }
        return false;
      });
      if (!dup) out.push(s);
    }
  }
  return out;
};

/** Platforms a merged movie entry is actually listed on. */
const moviePlatforms = (m) =>
  Array.isArray(m?.sources) && m.sources.length ? m.sources : [m?.source].filter(Boolean);

/**
 * Structured alert flow: pick theatre → pick date → connect Telegram →
 * "We'll check it for you". Used from the movie page (suggested theatres,
 * real show dates) and from the Alerts page (free-form custom alert).
 */
export default function AlertModal({
  open,
  onClose,
  tgStatus,
  refreshTg,
  initial = {},
  showCity = false,
  showPlatform = false,
  onSaved,
}) {
  const navigate = useNavigate();

  const [movieTitle, setMovieTitle] = useState('');
  const [selectedMovieMeta, setSelectedMovieMeta] = useState(null);
  const [cityMovies, setCityMovies] = useState([]);
  const [movieOpen, setMovieOpen] = useState(false);
  const [movieActive, setMovieActive] = useState(-1);
  const movieWrapRef = useRef(null);
  const [source, setSource] = useState('bookmyshow');
  const [cityCode, setCityCode] = useState('');
  const [cityName, setCityName] = useState('');
  const [theater, setTheater] = useState('');
  const [citySuggestions, setCitySuggestions] = useState([]);   // city-wide union (both platforms)
  const [movieSuggestions, setMovieSuggestions] = useState([]); // picked movie's own theatres
  const [loadingTheaters, setLoadingTheaters] = useState(false);
  const [targetDate, setTargetDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [otp, setOtp] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [checkingLink, setCheckingLink] = useState(false);

  // Re-initialise whenever the modal is (re)opened.
  useEffect(() => {
    if (!open) return;
    setMovieTitle(initial.movieTitle || '');
    setSelectedMovieMeta(null);
    setMovieOpen(false);
    setMovieActive(-1);
    setSource(initial.source || 'bookmyshow');
    setCityCode(initial.cityCode || '');
    setCityName(initial.cityName || '');
    setTheater(initial.theater || '');
    setCitySuggestions([]);
    setMovieSuggestions([]);
    setTargetDate(initial.targetDate || '');
    setSaved(false);
    setOtp(null);
    setSaving(false);
    setGenerating(false);
    setCheckingLink(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const onDoc = (e) => {
      if (movieWrapRef.current && !movieWrapRef.current.contains(e.target)) setMovieOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const connected = !!tgStatus?.connected;
  const botName = tgStatus?.bot_username || 'Theatre_Movie_tracker_bot';
  const initialSuggestions = Array.isArray(initial.suggestions) ? initial.suggestions : [];
  // Always the union: the movie's own theatres first (most relevant), then
  // every other theatre we know in the city from BOTH platforms — including
  // ones that haven't started listing this movie yet.
  const suggestions = mergeSuggestions(initialSuggestions, movieSuggestions, citySuggestions);
  const showDates = Array.isArray(initial.showDates) ? initial.showDates : [];

  // Selecting a movie from the list: commit it, and if it's only listed on
  // one platform, watch it there — an alert against a platform that doesn't
  // list the movie could never fire.
  const pickMovieFromList = (m) => {
    setMovieTitle(m.title);
    setSelectedMovieMeta(m);
    setMovieOpen(false);
    setMovieActive(-1);
    const srcs = moviePlatforms(m);
    if (srcs.length === 1 && srcs[0] !== source) setSource(srcs[0]);
  };

  // Load city movies + a city-wide theatre list. Neither platform exposes a
  // city-wide venue endpoint, but every currently-showing movie carries its
  // city's venues — so borrow a few seeds PER PLATFORM and union them. This
  // covers theatres that haven't started listing the picked movie yet, and it
  // keeps running even when the movie page already supplied its own list.
  useEffect(() => {
    if (!open || !cityCode) {
      setCityMovies([]);
      setCitySuggestions([]);
      return;
    }

    let cancelled = false;
    const loadCityData = async () => {
      let list = cityMoviesCache.get(cityCode);
      if (!list) {
        try {
          const res = await fetchCityMovies('both', cityCode);
          list = Array.isArray(res.data?.movies) ? res.data.movies : [];
          if (list.length) cityMoviesCache.set(cityCode, list);
        } catch {
          list = [];
        }
      }
      if (cancelled) return;
      setCityMovies(list);

      // City-wide union is cached per city (localStorage-backed, so it
      // survives reloads) and ACCUMULATES: every top-up merges fresh seeds
      // into what we already know — the list only ever grows.
      const cachedEntry = cityTheatersCache.get(cityCode);
      const cachedTheaters = Array.isArray(cachedEntry) ? cachedEntry : cachedEntry?.list;
      const cacheFresh =
        !Array.isArray(cachedEntry) &&
        cachedEntry?.at &&
        Date.now() - cachedEntry.at < 5 * 60 * 1000;
      if (cachedTheaters?.length) {
        setCitySuggestions(cachedTheaters); // stale-while-revalidate
        if (cacheFresh) return;
      }

      // Neither platform has a city-wide venue endpoint, so borrow venue
      // data from seed movies PER PLATFORM. A movie's venues only cover the
      // theatres playing THAT movie, and the listings rotate between calls —
      // so sample seeds SPREAD across every platform-available title (both
      // statuses folded via alt ids), then top up from the cache.
      const platformId = (m, platform) =>
        m.source === platform ? m.source_movie_id : m.alt_movie_id;
      const keyOf = (m) =>
        `${m.source_movie_id || ''}:${m.alt_movie_id || ''}:${normTitle(m.title)}`;
      // Titles to borrow venue data from: platform-available, now-showing
      // first (upcoming rarely has venues yet — only added in retry mode).
      const seedsFor = (movieList, platform, count, exclude, includeUpcoming = false) => {
        const avail = movieList.filter(
          (m) => platformId(m, platform) && !exclude?.has(keyOf(m))
        );
        const nowShowing = avail.filter((m) => m.release_status !== 'upcoming');
        const picks = spreadPicks(nowShowing, count);
        // upcoming titles rarely have venues yet — only used in retry mode,
        // or when now-showing is empty (all-new city)
        if ((includeUpcoming || !picks.length) && picks.length < count) {
          picks.push(
            ...spreadPicks(
              avail.filter((m) => m.release_status === 'upcoming'),
              count - picks.length
            )
          );
        }
        return picks;
      };

      const fetchSeed = async (m, platform) => {
        const metaIsBms = m.source === 'bookmyshow';
        const wantBms = platform === 'bookmyshow';
        let mId;
        let mSlug;
        let altId = null;
        let altSlug = null;
        if (wantBms === metaIsBms) {
          mId = m.source_movie_id;
          mSlug = m.slug || null;
          altId = m.alt_movie_id || null;
          altSlug = m.alt_slug || null;
        } else {
          mId = m.alt_movie_id || null;
          mSlug = m.alt_slug || null;
          altId = m.source_movie_id || null;
          altSlug = m.slug || null;
        }
        if (!mId) return [];
        try {
          const res = await fetchTheaters(platform, mId, cityCode, {
            slug: mSlug,
            altId,
            altSlug,
          });
          return Array.isArray(res.data?.suggestions) && res.data.suggestions.length
            ? res.data.suggestions
            : (res.data?.theaters || []).map((t) => ({
                id: t.id,
                name: t.name,
                address: t.address,
                chain: t.chain,
                distance: t.distance,
              }));
        } catch {
          return [];
        }
      };

      const tried = new Set();
      const wave = async (movieList, includeUpcoming = false) => {
        const bms = seedsFor(movieList, 'bookmyshow', 40, tried, includeUpcoming);
        const dist = seedsFor(movieList, 'district', 60, tried, includeUpcoming);
        [...bms, ...dist].forEach((m) => tried.add(keyOf(m)));
        const seeds = [
          ...bms.map((m) => [m, 'bookmyshow']),
          ...dist.map((m) => [m, 'district']),
        ];
        if (!seeds.length) return [];
        return Promise.all(seeds.map(([m, p]) => fetchSeed(m, p)));
      };

      setLoadingTheaters(true);
      try {
        // Wave 1: sweep every now-showing platform-available title in the
        // snapshot (the wide releases carry most venues).
        const w1 = await wave(list);
        if (cancelled) return;
        // merge with anything we already knew for this city (accumulation)
        let union = mergeSuggestions(cachedTheaters || [], ...w1);

        // scrape-movies snapshots vary between calls — a thin one misses the
        // venue-rich titles. If the union still looks small, retry once with
        // a FRESH list, only titles we haven't tried (incl. upcoming).
        if (union.length < 15 && !retriedLists.has(cityCode)) {
          retriedLists.add(cityCode);
          try {
            const res = await fetchCityMovies('both', cityCode);
            const list2 = Array.isArray(res.data?.movies) ? res.data.movies : [];
            if (list2.length) {
              const w2 = await wave(list2, true);
              if (cancelled) return;
              union = mergeSuggestions(union, ...w2);
              if (list2.length > list.length) {
                cityMoviesCache.set(cityCode, list2);
                setCityMovies(list2);
              }
            }
          } catch { /* keep what we have */ }
        }

        if (cancelled) return;
        if (union.length) {
          cityTheatersCache.set(cityCode, { at: Date.now(), list: union });
          persistCityTheaters();
        }
        setCitySuggestions(union);
      } finally {
        if (!cancelled) setLoadingTheaters(false);
      }
    };

    loadCityData();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cityCode]);

  // A movie picked from the list gets its own venue list (its theatres can be
  // a subset of the city's) — merge it IN FRONT of the city-wide union, never
  // replace the union, so theatres that haven't started listing it stay listed.
  useEffect(() => {
    if (!open || !selectedMovieMeta || !cityCode) return;
    const m = selectedMovieMeta;
    const metaIsBms = m.source === 'bookmyshow';
    const wantBms = source === 'bookmyshow';
    let mId;
    let mSlug;
    let altId = null;
    let altSlug = null;
    if (wantBms === metaIsBms) {
      mId = m.source_movie_id;
      mSlug = m.slug || null;
      altId = m.alt_movie_id || null;
      altSlug = m.alt_slug || null;
    } else {
      // selected platform is the "other" one for this entry → use its folded ids
      mId = m.alt_movie_id || null;
      mSlug = m.alt_slug || null;
      altId = m.source_movie_id || null;
      altSlug = m.slug || null;
    }
    if (!mId) return;

    let cancelled = false;
    setLoadingTheaters(true);
    (async () => {
      try {
        const res = await fetchTheaters(source, mId, cityCode, {
          slug: mSlug,
          altId,
          altSlug,
        });
        if (cancelled) return;
        const sugg = Array.isArray(res.data?.suggestions) ? res.data.suggestions : [];
        setMovieSuggestions(sugg);
      } catch {
        if (!cancelled) setMovieSuggestions([]);
      } finally {
        if (!cancelled) setLoadingTheaters(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedMovieMeta, source, cityCode]);

  // While an OTP is on screen, listen for the bot linking the account.
  useEffect(() => {
    if (!open || !otp || connected) return;
    const id = setInterval(async () => {
      try {
        const res = await telegram.status();
        if (res?.data?.connected) {
          setOtp(null);
          refreshTg?.();
          toast.success('🎉 Telegram linked successfully!');
        }
      } catch (_) { /* keep listening */ }
    }, 3000);
    return () => clearInterval(id);
  }, [open, otp, connected, refreshTg]);

  const handleGenerateOtp = async () => {
    setGenerating(true);
    try {
      const data = await telegram.generateOtp();
      setOtp(data);
      toast.success(`Code generated — send it to @${data.bot_username || botName}`);
    } catch (err) {
      toast.error(err.message || 'Failed to generate OTP');
    } finally {
      setGenerating(false);
    }
  };

  const handleCheckLinked = async () => {
    setCheckingLink(true);
    try {
      const res = await telegram.status();
      if (res?.data?.connected) {
        setOtp(null);
        refreshTg?.();
        toast.success('🎉 Telegram linked successfully!');
      } else {
        toast.error('Not linked yet — send the code to the bot first.');
      }
    } catch (_) {
      toast.error('Could not check status, try again.');
    } finally {
      setCheckingLink(false);
    }
  };

  const handleConfirm = async (e) => {
    e?.preventDefault?.();
    if (!movieTitle.trim()) {
      toast.error('Please enter the movie title');
      return;
    }
    if (!connected) {
      toast.error('Connect Telegram first — that is where the alert is delivered.');
      return;
    }
    // Resolve the movie's ids for the selected platform: picked from the list
    // → its folded ids; untouched title from the movie page → original ids.
    // (Never reuse the movie page's ids after the title was edited away.)
    const sameAsInitial = normTitle(movieTitle) === normTitle(initial.movieTitle || '');
    const meta = selectedMovieMeta;
    let primaryId = null;
    let primarySlug = null;
    let altId = null;
    if (meta) {
      const metaIsBms = meta.source === 'bookmyshow';
      const wantBms = source === 'bookmyshow';
      if (metaIsBms === wantBms) {
        primaryId = meta.source_movie_id || null;
        primarySlug = meta.slug || null;
        altId = meta.alt_movie_id || null;
      } else {
        primaryId = meta.alt_movie_id || null;
        primarySlug = meta.alt_slug || null;
        altId = meta.source_movie_id || null;
      }
    } else if (sameAsInitial && source === (initial.source || 'bookmyshow')) {
      primaryId = initial.sourceMovieId || null;
      primarySlug = initial.slug || null;
      altId = initial.altSourceMovieId || null;
    }
    setSaving(true);
    try {
      const { error } = await alerts.create({
        movie_title: movieTitle.trim(),
        source,
        source_movie_id: primaryId,
        slug: primarySlug,
        alt_source_movie_id: altId,
        city_code: cityCode || initial.cityCode || 'hyderabad',
        city_name: cityName || initial.cityName || null,
        theater_name: theater.trim() || null,
        language: meta?.language || (sameAsInitial ? initial.language : null) || null,
        target_date: targetDate || null,
        is_active: true,
        status: 'pending',
      });
      if (error) throw error;
      setSaved(true);
      onSaved?.();
    } catch (err) {
      toast.error(err.message || 'Failed to save alert');
    } finally {
      setSaving(false);
    }
  };

  const stepLabel = (n, text) => (
    <div className="flex items-center gap-2 mb-2">
      <span className="w-5 h-5 rounded-full bg-accent-500/20 text-accent-400 text-[10px] font-black flex items-center justify-center">
        {n}
      </span>
      <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">{text}</span>
    </div>
  );

  const cityLabel = cityName || (cityCode ? cityCode.charAt(0).toUpperCase() + cityCode.slice(1) : '');

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="glass-panel p-6 sm:p-8 rounded-4xl max-w-xl w-full max-h-[92vh] overflow-y-auto relative border border-white/15"
          >
            <button
              onClick={onClose}
              aria-label="Close"
              className="absolute top-5 right-5 text-white/50 hover:text-white p-2 rounded-xl hover:bg-white/5 transition-colors z-10"
            >
              <X size={20} />
            </button>

            {saved ? (
              <div className="text-center py-4">
                <div className="w-16 h-16 rounded-3xl bg-green-500/20 text-green-400 flex items-center justify-center mx-auto mb-5 shadow-neon">
                  <CheckCircle size={34} />
                </div>
                <h3 className="text-2xl font-bold font-display text-white mb-2">
                  We'll check it for you
                </h3>
                <p className="text-white/60 text-sm leading-relaxed mb-6">
                  Our scanner runs every minute. The second {theater ? (
                    <strong className="text-white">{theater}</strong>
                  ) : (
                    <>bookings in <strong className="text-white">{cityLabel || 'your city'}</strong></>
                  )} opens {movieTitle} tickets, you get a Telegram message — usually within a minute.
                </p>

                <div className="text-left bg-white/5 p-4 rounded-2xl border border-white/10 mb-6 space-y-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Movie</span>
                    <span className="text-white font-semibold text-right">{movieTitle}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Theatre</span>
                    <span className="text-white font-semibold text-right">
                      {theater || `All theatres in ${cityLabel}`}
                    </span>
                  </div>
                  {initial.language && (
                    <div className="flex justify-between gap-3">
                      <span className="text-white/40">Language</span>
                      <span className="text-white font-semibold">{initial.language}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Show date</span>
                    <span className="text-white font-semibold">
                      {targetDate || 'First date that opens'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Platform</span>
                    <span className="text-white font-semibold">
                      {source === 'district' ? 'District' : 'BookMyShow'}
                      {initial.altSourceMovieId ? ' + other' : ''}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={() => { onClose(); navigate('/alerts'); }}
                    className="btn-primary flex-1 justify-center text-sm py-3.5 shadow-neon"
                  >
                    <Bell size={17} /> View my alerts
                  </button>
                  <button onClick={onClose} className="btn-outline flex-1 justify-center text-sm py-3.5">
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirm} className="space-y-5">
                <div className="flex items-center gap-3 mb-1 pr-8">
                  <div className="w-12 h-12 rounded-2xl bg-accent-500/20 text-accent-400 flex items-center justify-center shadow-neon shrink-0">
                    <Sparkles size={24} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xl font-bold font-display text-white leading-tight">
                      Set your alert
                    </h3>
                    <p className="text-xs text-white/50">
                      Theatre → date → Telegram. We watch, you get pinged.
                    </p>
                  </div>
                </div>

                {/* 1 — Movie */}
                <div ref={movieWrapRef} className={`relative ${movieOpen ? 'z-40' : ''}`}>
                  {stepLabel(1, 'Movie')}
                  <input
                    type="text"
                    value={movieTitle}
                    onChange={(e) => {
                      setMovieTitle(e.target.value);
                      if (selectedMovieMeta) {
                        setSelectedMovieMeta(null);
                        // back to the city-wide theatre list (movie's own drop out of the merge)
                        setMovieSuggestions([]);
                      }
                      if (showCity && cityCode) {
                        setMovieOpen(true);
                        setMovieActive(-1);
                      }
                    }}
                    onFocus={() => {
                      if (showCity && cityCode && cityMovies.length > 0) setMovieOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (!movieOpen) return;
                      const list = cityMovies
                        .filter((m) => m.title.toLowerCase().includes(movieTitle.trim().toLowerCase()))
                        .slice(0, 10);
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setMovieActive((i) => Math.min(i + 1, list.length - 1));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setMovieActive((i) => Math.max(i - 1, 0));
                      } else if (e.key === 'Enter' && movieActive >= 0 && list[movieActive]) {
                        e.preventDefault();
                        pickMovieFromList(list[movieActive]);
                      } else if (e.key === 'Escape') {
                        setMovieOpen(false);
                      }
                    }}
                    placeholder="e.g. Avengers: Doomsday"
                    className="glass-input text-sm py-3.5"
                    autoComplete="off"
                  />
                  {showCity && movieOpen && cityCode && (() => {
                    const q = movieTitle.trim().toLowerCase();
                    const matches = cityMovies
                      .filter((m) => !q || m.title.toLowerCase().includes(q))
                      .slice(0, 10);
                    if (!matches.length) return null;
                    return (
                      <div
                        role="listbox"
                        className="absolute left-0 right-0 top-full mt-2 z-50 max-h-64 overflow-y-auto rounded-2xl border border-white/15 bg-[#0f1115] shadow-2xl py-2"
                      >
                        {matches.map((m, i) => {
                          const isUpcoming = m.release_status === 'upcoming';
                          return (
                            <button
                              key={m.source_movie_id || m.title + i}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => pickMovieFromList(m)}
                              onMouseEnter={() => setMovieActive(i)}
                              className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                                i === movieActive ? 'bg-accent-500/15' : 'hover:bg-white/5'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Film size={14} className="text-white/40 shrink-0" />
                                <div className="min-w-0">
                                  <span className="block text-sm font-semibold text-white truncate">{m.title}</span>
                                  {m.language && (
                                    <span className="block text-[11px] text-white/40 truncate">{m.language}</span>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border shrink-0 ${
                                  isUpcoming
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                                }`}
                              >
                                {isUpcoming ? 'Upcoming' : 'Showing'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {/* City + platform (custom alerts only) */}
                {(showCity || showPlatform) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {showCity && (
                      <div>
                        {stepLabel(2, 'City')}
                        <CitySearch
                          source={source}
                          value={cityCode}
                          label={cityName}
                          onChange={(code, name) => { setCityCode(code); setCityName(name); }}
                          placeholder="Search any Indian city…"
                        />
                      </div>
                    )}
                    {showPlatform && (
                      <div>
                        {stepLabel(showCity ? 3 : 2, 'Platform to watch')}
                        <select
                          value={source}
                          onChange={(e) => setSource(e.target.value)}
                          className="glass-input text-sm py-3.5"
                        >
                          <option value="bookmyshow">BookMyShow</option>
                          <option value="district">District</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* Theatre */}
                <div>
                  {stepLabel(showCity && showPlatform ? 4 : showCity || showPlatform ? 3 : 2, 'Your theatre')}
                  <TheaterSelect
                    options={suggestions}
                    value={theater}
                    onChange={setTheater}
                    cityLabel={cityLabel}
                    loading={loadingTheaters}
                    placeholder={suggestions.length ? 'Search your theatre…' : 'Theatre name (e.g. Cinepolis)…'}
                  />
                  <p className="text-[11px] text-white/40 mt-1.5">
                    {loadingTheaters
                      ? `Finding theatres in ${cityLabel || 'your city'}…`
                      : suggestions.length
                        ? `${suggestions.length} theatre${suggestions.length !== 1 ? 's' : ''} found${cityLabel ? ` in ${cityLabel}` : ''} — pick yours, or leave blank to watch every theatre.`
                        : 'Leave blank to get notified as soon as ANY theatre opens booking.'}
                  </p>
                </div>

                {/* Date */}
                <div>
                  {stepLabel(showCity && showPlatform ? 5 : showCity || showPlatform ? 4 : 3, 'Show date')}
                  {showDates.length > 0 ? (
                    <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
                      <button
                        type="button"
                        onClick={() => setTargetDate('')}
                        className={`flex-shrink-0 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                          !targetDate
                            ? 'bg-gradient-to-r from-accent-500 to-cinema-600 text-white border-transparent shadow-neon'
                            : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        Any date
                      </button>
                      {showDates.map((d) => {
                        const dt = new Date(`${d}T00:00:00`);
                        const active = targetDate === d;
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setTargetDate(d)}
                            className={`flex-shrink-0 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                              active
                                ? 'bg-gradient-to-r from-accent-500 to-cinema-600 text-white border-transparent shadow-neon'
                                : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10'
                            }`}
                          >
                            {dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="flex items-center gap-2.5 mt-1">
                    <Calendar size={16} className="text-white/40 shrink-0" />
                    <input
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="glass-input text-sm py-3 flex-1"
                    />
                  </div>
                  <p className="text-[11px] text-white/40 mt-1.5">
                    {targetDate
                      ? `Watching ${targetDate} specifically.`
                      : 'Blank = we alert you the moment ANY date opens.'}
                  </p>
                </div>

                {/* Telegram gate */}
                <div>
                  {stepLabel(showCity && showPlatform ? 6 : showCity || showPlatform ? 5 : 4, 'Telegram notification')}
                  {connected ? (
                    <div className="flex items-center gap-3 bg-green-500/10 border border-green-500/25 rounded-2xl p-4">
                      <div className="w-9 h-9 rounded-xl bg-green-500/20 text-green-400 flex items-center justify-center shrink-0">
                        <CheckCircle size={18} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white">Telegram connected</p>
                        <p className="text-xs text-white/50 truncate">
                          Alerts go to{' '}
                          {tgStatus.link?.telegram_username
                            ? `@${tgStatus.link.telegram_username}`
                            : `chat ${tgStatus.link?.telegram_chat_id}`}
                          {' '}via @{botName}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                          <Bot size={18} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white">Connect Telegram to continue</p>
                          <p className="text-xs text-white/50">
                            Alerts are delivered on Telegram — link @{botName} once with a 6-digit code.
                          </p>
                        </div>
                      </div>

                      {!otp ? (
                        <button
                          type="button"
                          onClick={handleGenerateOtp}
                          disabled={generating}
                          className="btn-primary w-full justify-center text-sm py-3 shadow-neon"
                        >
                          {generating
                            ? <RefreshCw size={16} className="animate-spin" />
                            : <><Send size={16} /> Generate connect code</>}
                        </button>
                      ) : (
                        <div className="space-y-3 bg-black/30 rounded-xl p-4 border border-white/10">
                          <div className="flex items-center justify-center gap-3">
                            <span className="font-mono text-3xl font-black tracking-widest text-accent-400 select-all">
                              {otp.otp}
                            </span>
                          </div>
                          <a
                            href={otp.telegram_url || `https://t.me/${botName}?start=${otp.otp}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-primary w-full justify-center text-sm py-3 shadow-neon"
                          >
                            <Send size={16} /> Open @{botName} in Telegram <ExternalLink size={14} />
                          </a>
                          <div className="flex items-center gap-2 text-[11px] text-white/40 justify-center">
                            <span className="w-1.5 h-1.5 rounded-full bg-accent-500 animate-ping" />
                            Listening for the bot — expires in 15 minutes
                          </div>
                          <button
                            type="button"
                            onClick={handleCheckLinked}
                            disabled={checkingLink}
                            className="btn-outline w-full justify-center text-sm py-3"
                          >
                            {checkingLink
                              ? <RefreshCw size={15} className="animate-spin" />
                              : <><CheckCircle size={15} /> I've sent it — check now</>}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Confirm */}
                <div className="pt-1 space-y-3">
                  <button
                    type="submit"
                    disabled={saving || !connected}
                    className="btn-primary w-full justify-center text-base py-4 shadow-neon"
                  >
                    {saving ? (
                      <RefreshCw size={18} className="animate-spin" />
                    ) : connected ? (
                      <><Bell size={18} /> We'll check it for you</>
                    ) : (
                      <><Bot size={18} /> Connect Telegram to continue</>
                    )}
                  </button>
                  <p className="text-[11px] text-white/40 text-center">
                    Scanned every minute · one alert per opening · pause or delete anytime
                  </p>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
