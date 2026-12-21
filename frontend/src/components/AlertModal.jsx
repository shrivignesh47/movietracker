import submitPayment from '../submitPayment';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  X, Bell, Calendar, Send, CheckCircle, RefreshCw,
  ExternalLink, Sparkles, Bot, Film, IndianRupee, ShieldCheck,
} from 'lucide-react';
import {
  telegram, movies as fetchCityMovies, theaters as fetchTheaters,
  checkout, supabase,
} from '../api';
import TheaterSelect from './TheaterSelect';
import CitySearch from './CitySearch';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { dayparts, todayISO } from '../showtimeFilters';
import { refundPolicyPath, refundPolicySummary } from '../trackerOffers';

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
const doomsday = {
  title: 'Avengers: Doomsday', source: 'bookmyshow', source_movie_id: 'ET00439706',
  slug: 'avengers-doomsday', alt_movie_id: 'MV176735', alt_slug: 'avengers-doomsday',
  languages: ['English', 'Tamil'],
};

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

/**
 * Structured alert flow: pick theatre → pick date → connect Telegram →
 * "We'll check it for you". Used from the movie page (suggested theatres,
 * real show dates) and from the Alerts page (free-form custom alert).
 * Every alert watches BOTH platforms — there is no platform picker.
 */
export default function AlertModal({
  open,
  onClose,
  tgStatus,
  refreshTg,
  initial = {},
  showCity = false,
  prebooking = false,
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
  const [loadingMovieTheaters, setLoadingMovieTheaters] = useState(false);
  const [targetDate, setTargetDate] = useState('');
  const [language, setLanguage] = useState('');
  const [timeWindow, setTimeWindow] = useState('');
  const [providerLanguages, setProviderLanguages] = useState([]);
  const [bmsLanguageEvents, setBmsLanguageEvents] = useState({});
  const [seatBlock, setSeatBlock] = useState({ enabled: false, row: 'H', seats: '11,12,13,14,15', audi: '' });
  const [saving, setSaving] = useState(false);
  const [emailNotifications, setEmailNotifications] = useState(false);
  const [saved, setSaved] = useState(false);
  const [otp, setOtp] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [checkingLink, setCheckingLink] = useState(false);
  // Payment gate: alerts are created only AFTER sign-in + plan slot or PayU.
  const [user, setUser] = useState(undefined); // undefined = session check running
  const [quote, setQuote] = useState(null);    // {mode: plan_slot|pay_per_alert|plan_required, …}
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [phone, setPhone] = useState('');
  const [quoteError, setQuoteError] = useState('');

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
    setLoadingMovieTheaters(false);
    setCitySuggestions([]);
    setMovieSuggestions([]);
    setTargetDate(initial.targetDate || '');
    setLanguage(initial.language || '');
    setTimeWindow(initial.timeWindow || '');
    setProviderLanguages([]);
    setBmsLanguageEvents({});
    setSeatBlock({ enabled: false, row: 'H', seats: '11,12,13,14,15', audi: '' });
    setSaved(false);
    setOtp(null);
    setSaving(false);
    setEmailNotifications(false);
    setGenerating(false);
    setCheckingLink(false);
    setQuote(null);
    setCouponCode('');
    setPhone('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Sign-in check: browsing needs no account, CREATING an alert does.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (alive) setUser(session?.user || null);
    });
    return () => { alive = false; };
  }, [open]);

  // Price quote for this movie (debounced): a free plan slot beats everything,
  // then the superadmin's per-movie price (Doomsday = ₹50), else the plan.
  useEffect(() => {
    if (!open || !user || !movieTitle.trim()) {
      setQuote(null);
      return undefined;
    }
    let alive = true;
    setQuoteLoading(true);
    setQuoteError('');
    const t = setTimeout(async () => {
      const { data, error } = await checkout.quote(movieTitle.trim(), couponCode.trim());
      if (alive) {
        if (data) setQuote(data);
        setQuoteError(error?.error || '');
        setQuoteLoading(false);
      }
    }, 350);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user, movieTitle, couponCode]);

  useEffect(() => {
    const onDoc = (e) => {
      if (movieWrapRef.current && !movieWrapRef.current.contains(e.target)) setMovieOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const connected = !!tgStatus?.connected;
  // Friendly name for prose; the @username only on links that open the bot.
  const botName = tgStatus?.bot_username || 'Theatre_Movie_tracker_bot';
  const botDisplay = tgStatus?.bot_display_name || 'Movie_tracker';
  const botLabel = `${botDisplay} (@${botName})`;
  const initialSuggestions = Array.isArray(initial.suggestions) ? initial.suggestions : [];
  // Always the union: the movie's own theatres first (most relevant), then
  // every other theatre we know in the city from BOTH platforms — including
  // ones that haven't started listing this movie yet.
  const suggestions = prebooking
    ? citySuggestions.map((item) => ({ ...item, distance: null }))
    : mergeSuggestions(initialSuggestions, movieSuggestions, citySuggestions);
  const showDates = Array.isArray(initial.showDates) ? initial.showDates : [];

  // Selecting a movie from the list: commit it. `source` only records which
  // platform the merged entry is PRIMARY on (for the alert row) — both
  // platforms are always watched regardless.
  const pickMovieFromList = (m) => {
    if (normTitle(movieTitle) !== normTitle(m.title)) setLanguage('');
    setMovieTitle(m.title);
    setSelectedMovieMeta(m);
    setMovieOpen(false);
    setMovieActive(-1);
    if (m.source && m.source !== source) setSource(m.source);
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
  // a subset of the city's) — from BOTH platforms, merged together. It is
  // merged IN FRONT of the city-wide union, never replace the union, so
  // theatres that haven't started listing it stay listed.
  const listedMovie = prebooking && cityMovies.find((movie) => normTitle(movie.title) === normTitle(movieTitle));
  const isDoomsday = normTitle(movieTitle) === normTitle(doomsday.title);
  const movieForTheaters = selectedMovieMeta || listedMovie || (prebooking && isDoomsday ? doomsday : null);
  const sameInitialTitle = normTitle(movieTitle) === normTitle(initial.movieTitle || '');
  const languageOptions = [...new Map([
    ...(sameInitialTitle ? initial.languages || [] : []),
    ...(isDoomsday ? doomsday.languages : []),
    ...providerLanguages,
    movieForTheaters?.language,
    language,
  ].filter(Boolean).flatMap((value) => String(value).split(/\s*(?:,|\||\band\b)\s*/i))
    .map((value) => value.trim()).filter((value) => /^[a-z][a-z -]{1,28}$/i.test(value))
    .map((value) => [value.toLowerCase(), value])).values()];
  useEffect(() => {
    const m = movieForTheaters || (sameInitialTitle && initial.sourceMovieId ? {
      source: initial.source, source_movie_id: initial.sourceMovieId, slug: initial.slug,
      alt_movie_id: initial.altSourceMovieId, alt_slug: initial.altSlug,
    } : null);
    setProviderLanguages([]);
    setBmsLanguageEvents({});
    if (!open || !m || !cityCode) {
      setLoadingMovieTheaters(false);
      return;
    }
    const metaIsBms = m.source === 'bookmyshow';
    // ids to hit one platform with: primary ids when it IS that platform,
    // the folded alt ids when it's the other one.
    const idsFor = (platform) => {
      const wantBms = platform === 'bookmyshow';
      if (wantBms === metaIsBms) {
        return {
          id: m.source_movie_id || null,
          slug: m.slug || null,
          altId: m.alt_movie_id || null,
          altSlug: m.alt_slug || null,
        };
      }
      return {
        id: m.alt_movie_id || null,
        slug: m.alt_slug || null,
        altId: m.source_movie_id || null,
        altSlug: m.slug || null,
      };
    };
    const fetchOne = async (platform) => {
      const { id, slug, altId, altSlug } = idsFor(platform);
      if (!id) return null;
      try {
        const res = await fetchTheaters(platform, id, cityCode, { slug, altId, altSlug });
        return res.data;
      } catch {
        return null;
      }
    };

    let cancelled = false;
    setLoadingMovieTheaters(!prebooking);
    (async () => {
      try {
        const feeds = await Promise.all([fetchOne('bookmyshow'), fetchOne('district')]);
        if (cancelled) return;
        if (!prebooking) setMovieSuggestions(mergeSuggestions(...feeds.filter(Boolean).flatMap((feed) =>
          [feed.suggestions || [], feed.theaters || []])));
        setProviderLanguages(feeds.flatMap((feed) => feed?.languages || []));
        const codes = new Map();
        for (const theatre of feeds[0]?.theaters || []) {
          for (const session of theatre.sessions || []) {
            const name = session.language?.trim().toLowerCase();
            if (!name || !/^ET\d+$/.test(session.eventCode)) continue;
            if (!codes.has(name)) codes.set(name, new Set());
            codes.get(name).add(session.eventCode);
          }
        }
        setBmsLanguageEvents(Object.fromEntries([...codes].filter(([, values]) => values.size === 1)
          .map(([name, values]) => [name, [...values][0]])));
      } catch {
        if (!cancelled) setMovieSuggestions([]);
      } finally {
        if (!cancelled) setLoadingMovieTheaters(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, movieForTheaters, cityCode, prebooking, sameInitialTitle, initial.sourceMovieId]);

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

  // The alert row itself — payload only; the row is created server-side
  // (plan slot or after PayU confirms), never from the browser.
  const buildAlertPayload = () => {
    // Resolve the movie's ids: picked from the list → its folded ids (primary
    // platform + the other one); untouched title from the movie page → the
    // ids it came with. Both platforms are watched — primary goes in `source`,
    // the other platform's id in `alt_source_movie_id`.
    // (Never reuse the movie page's ids after the title was edited away.)
    const sameAsInitial = normTitle(movieTitle) === normTitle(initial.movieTitle || '');
    const meta = movieForTheaters;
    let primaryId = null;
    let primarySlug = null;
    let altId = null;
    if (meta) {
      primaryId = meta.source_movie_id || null;
      primarySlug = meta.slug || null;
      altId = meta.alt_movie_id || null;
    } else if (sameAsInitial) {
      primaryId = initial.sourceMovieId || null;
      primarySlug = initial.slug || null;
      altId = initial.altSourceMovieId || null;
    }
    return {
      movie_title: movieTitle.trim(),
      source: meta?.source || source,
      source_movie_id: primaryId,
      slug: primarySlug,
      alt_source_movie_id: altId,
      alt_slug: meta ? meta.alt_slug || null : (sameAsInitial ? initial.altSlug || null : null),
      city_code: cityCode,
      city_name: cityName || initial.cityName || null,
      theater_name: theater.trim() || null,
      language: language || null,
      bms_language_event_code: bmsLanguageEvents[language.trim().toLowerCase()] || null,
      target_date: targetDate || null,
      time_window: timeWindow || null,
      email_notifications: emailNotifications,
    };
  };

  const handleConfirm = async (e) => {
    e?.preventDefault?.();
    if (!movieTitle.trim()) {
      toast.error('Please enter the movie title');
      return;
    }
    if (!cityCode) {
      toast.error('Choose a city for your alert.');
      return;
    }
    if (targetDate && targetDate < todayISO()) {
      toast.error('That show date has ended. Choose another date.');
      return;
    }
    if (!user) return; // sign-in panel is showing instead
    if (!connected) {
      toast.error('Connect Telegram first — that is where the alert is delivered.');
      return;
    }
    if (!quote || quoteLoading || quoteError) {
      toast.error('Hold on — checking the price for this movie.');
      return;
    }

    const payload = buildAlertPayload();

    // Seat blocking: arm the local watcher (best effort — the service holds the
    // config file and polls every 60s; localStorage keeps a copy for reference).
    if (seatBlock.enabled) {
      const isBms = payload.source === 'bookmyshow';
      const primaryEt = (isBms ? payload.source_movie_id : payload.alt_source_movie_id) || payload.source_movie_id || 'ET00439706';
      // Doomsday plays in Tamil AND English under different event codes — watch every variant.
      const isDoomsday = /doomsday/i.test(`${payload.slug || ''} ${payload.movie_title || ''}`);
      const blockCfg = {
        enabled: true,
        movie_title: payload.movie_title,
        city_code: payload.city_code,
        date: payload.target_date || '2026-12-17',
        theater: payload.theater_name || '',
        row: seatBlock.row,
        seats: seatBlock.seats,
        audi: seatBlock.audi || null,
        event_code: isDoomsday
          ? [...new Set([primaryEt, 'ET00526312', 'ET00526306', 'ET00439706'])].join(',')
          : primaryEt,
        slug: (isBms ? payload.slug : payload.alt_slug) || payload.slug || 'avengers-doomsday',
        language: null, // seat blocking watches Tamil + English (any language)
        chat_id: tgStatus?.link?.telegram_chat_id || null,
      };
      try { localStorage.setItem('mt_seat_block', JSON.stringify(blockCfg)); } catch { /* private mode */ }
      fetch('/local-seatfinder/seat-block/config', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(blockCfg),
      }).catch(() => { /* service not running — armed on next start from localStorage is not needed; alert still works */ });
    }

    const coupon = couponCode.trim() || undefined;
    setSaving(true);
    try {
      // 1) Active plan with a free slot → alert created immediately, no payment.
      if (['plan_slot', 'free'].includes(quote.mode)) {
        const { data, error } = await checkout.useSlot(payload);
        if (error) throw new Error(error.message || error.error || 'Could not use your plan slot');
        setSaved(true);
        onSaved?.();
        return;
      }

      // 2) Per-movie price (Doomsday ₹50) or the ₹99 plan → PayU first.
      //    payu-return/payu-verify create the alert/plan AFTER success.
      const params = {
        product_type: quote.mode === 'pay_per_alert' ? 'alert' : 'plan',
        alert: payload,
        phone,
        expected_amount_paise: quote.amount_paise,
        expected_plan_trackers: quote.plan_trackers,
        expected_plan_days: quote.plan_days,
        expected_offer_kind: quote.offer_kind,
        package_id: quote.package_id,
      };
      if (coupon) params.coupon_code = coupon;

      const { data, error } = await checkout.pay(params);
      if (error) throw new Error(error.message || error.error || 'Could not start the payment');
      const payment = await submitPayment(data, phone, (message) => toast.error(message));
      if (payment) {
        setSaving(false);
        toast.success(data.free_checkout ? 'Your alert is active.' : 'Payment confirmed. Your alert is active.');
        onClose();
        navigate('/alerts');
      }
      return;
    } catch (err) {
      toast.error(err.message || 'Failed to save alert');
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

  const guestDialogRef = useRef(null);
  const isGuestOverlay = !user;
  useLayoutEffect(() => {
    const dialog = guestDialogRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [open, isGuestOverlay]);
  const Overlay = isGuestOverlay ? 'dialog' : 'div';
  return (
    <AnimatePresence>
      {open && (
        <Overlay ref={isGuestOverlay ? guestDialogRef : undefined}
          aria-label={isGuestOverlay ? 'Booking alert' : undefined}
          onCancel={isGuestOverlay ? (event) => { event.preventDefault(); onClose(); } : undefined}
          className={isGuestOverlay
            ? 'fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-white backdrop:bg-black/80 backdrop:backdrop-blur-md open:flex items-end justify-center sm:items-center sm:p-4'
            : 'fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md'}>
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="glass-panel p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-8 sm:pb-8 rounded-t-3xl sm:rounded-4xl max-w-xl w-full max-h-[92vh] overflow-y-auto relative border border-white/15"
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
                  {language && (
                    <div className="flex justify-between gap-3">
                      <span className="text-white/40">Language</span>
                      <span className="text-white font-semibold">{language}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Show date</span>
                    <span className="text-white font-semibold">
                      {targetDate || 'First date that opens'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Platforms</span>
                    <span className="text-white font-semibold">
                      BookMyShow + District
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
            ) : user === undefined ? (
              <div className="py-12 flex items-center justify-center">
                <RefreshCw size={26} className="text-accent-400 animate-spin" />
              </div>
            ) : user === null ? (
              /* ---- Login gate: browsing is free, creating an alert isn't ---- */
              <div className="text-center py-4">
                <div className="w-16 h-16 rounded-3xl bg-accent-500/15 text-accent-400 flex items-center justify-center mx-auto mb-5 shadow-neon">
                  <Bell size={30} />
                </div>
                <h3 className="text-2xl font-bold font-display text-white mb-2">
                  Sign in to set an alert
                </h3>
                <p className="text-white/60 text-sm leading-relaxed mb-6 max-w-sm mx-auto">
                  Searching and browsing are free. Creating an alert needs an account so your
                  trackers, plan and payments stay with you.
                </p>

                <div className="text-left bg-white/5 p-4 rounded-2xl border border-white/10 mb-6 space-y-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Movie</span>
                    <span className="text-white font-semibold text-right">
                      {movieTitle || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-white/40">Theatre</span>
                    <span className="text-white font-semibold text-right">
                      {theater || (cityLabel ? `All theatres in ${cityLabel}` : '—')}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/login?from=${encodeURIComponent(
                          `${window.location.pathname}${window.location.search}`
                        )}`
                      )
                    }
                    className="btn-primary flex-1 justify-center text-sm py-3.5 shadow-neon"
                  >
                    Sign in / Sign up <ExternalLink size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-outline flex-1 justify-center text-sm py-3.5"
                  >
                    Keep browsing
                  </button>
                </div>
                <p className="text-[11px] text-white/40 mt-4">
                  {refundPolicySummary} <Link to={refundPolicyPath} onClick={onClose} className="underline">Refund policy</Link>
                </p>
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
                      {prebooking ? 'Choose a theatre and get a Telegram alert when bookings open.' : 'Theatre → date → Telegram. We watch, you get pinged.'}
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
                      setLanguage('');
                      if (selectedMovieMeta) {
                        setSelectedMovieMeta(null);
                        setLanguage('');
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

                {/* City (custom alerts only) */}
                {showCity && (
                  <div>
                    {stepLabel(2, 'City')}
                    <CitySearch
                      source="both"
                      value={cityCode}
                      label={cityName}
                      onChange={(code, name) => {
                        if (code === cityCode) return;
                        setCityCode(code);
                        setCityName(name);
                        setCityMovies([]);
                        setCitySuggestions([]);
                        setMovieSuggestions([]);
                        setSelectedMovieMeta(null);
                        setTheater('');
                      }}
                      placeholder="Search any Indian city…"
                    />
                  </div>
                )}

                <div>
                  {stepLabel(showCity ? 3 : 2, 'Show preferences')}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm text-white/75">Language
                      <select className="glass-input mt-1" value={language} onChange={(event) => setLanguage(event.target.value)}>
                        <option value="">Any language</option>
                        {languageOptions.map((item) => <option key={item.toLowerCase()} value={item}>{item}</option>)}
                      </select>
                    </label>
                    <label className="text-sm text-white/75">Time window (IST)
                      <select className="glass-input mt-1" value={timeWindow} onChange={(event) => setTimeWindow(event.target.value)}>
                        <option value="">Any time</option>
                        {dayparts.map((part) => <option key={part} value={part.toLowerCase()}>{part}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="mt-1.5 text-[11px] text-white/50">Choose a time window even if exact showtimes are still unlisted.</p>
                </div>

                {/* Theatre */}
                <div>
                  {stepLabel(showCity ? 4 : 3, 'Your theatre')}
                  <TheaterSelect
                    options={suggestions}
                    value={theater}
                    onChange={setTheater}
                    cityLabel={cityLabel}
                    loading={loadingTheaters || loadingMovieTheaters}
                    placeholder={suggestions.length ? 'Search your theatre…' : 'Theatre name (e.g. Cinepolis)…'}
                  />
                  <p className="text-[11px] text-white/40 mt-1.5">
                    {loadingTheaters || loadingMovieTheaters
                      ? `Finding theatres in ${cityLabel || 'your city'}…`
                      : suggestions.length
                        ? `${suggestions.length} theatre${suggestions.length !== 1 ? 's' : ''} found${cityLabel ? ` in ${cityLabel}` : ''} — pick yours, or leave blank to watch every theatre.`
                        : 'Leave blank to get notified as soon as ANY theatre opens booking.'}
                  </p>
                </div>

                {/* Date */}
                <div>
                  {stepLabel(showCity ? 5 : 4, 'Show date')}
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
                      min={todayISO()}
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

                  {import.meta.env.DEV && <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
                    <label className="flex items-center justify-between gap-4">
                      <span>
                        <span className="block text-sm font-semibold">Local seat watcher</span>
                        <span className="mt-1 block text-xs text-white/65">
                          Watch the FIRST show and ping Telegram the instant your exact seats are free.
                        </span>
                      </span>
                      <span className="shrink-0">
                        <input type="checkbox" role="switch" aria-label="Seat blocking"
                          checked={seatBlock.enabled} disabled={saving}
                          onChange={(event) => setSeatBlock((s) => ({ ...s, enabled: event.target.checked }))}
                          className="peer sr-only" />
                        <span aria-hidden="true" className="relative block h-6 w-11 rounded-full bg-white/20 transition-colors after:absolute after:left-1 after:top-1 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-accent-500 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-300 peer-disabled:opacity-40" />
                      </span>
                    </label>
                    {seatBlock.enabled && (
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] uppercase tracking-wide text-white/40 mb-1">Row</label>
                          <input value={seatBlock.row} maxLength={4} placeholder="H"
                            onChange={(event) => setSeatBlock((s) => ({ ...s, row: event.target.value }))}
                            className="glass-input text-sm py-2.5" />
                        </div>
                        <div>
                          <label className="block text-[11px] uppercase tracking-wide text-white/40 mb-1">Seats (numbers)</label>
                          <input value={seatBlock.seats} placeholder="11,12,13,14,15"
                            onChange={(event) => setSeatBlock((s) => ({ ...s, seats: event.target.value }))}
                            className="glass-input text-sm py-2.5" />
                        </div>
                        <div>
                          <label className="block text-[11px] uppercase tracking-wide text-white/40 mb-1">Screen (any)</label>
                          <input value={seatBlock.audi} placeholder="LUXON"
                            onChange={(event) => setSeatBlock((s) => ({ ...s, audi: event.target.value }))}
                            className="glass-input text-sm py-2.5" />
                        </div>
                        <p className="col-span-3 text-[11px] text-white/40">
                          First show of {targetDate || 'the opening date'} · any language (Tamil &amp; English) ·
                          {seatBlock.audi ? ` ${seatBlock.audi} screen ·` : ''} the moment Row {seatBlock.row || 'H'} ·
                          {' '}{seatBlock.seats || '…'} are all free we Telegram you the direct BookMyShow
                          seat-selection link — open it and pay to lock them in.
                        </p>
                      </div>
                    )}
                  </div>}
                </div>

                {/* Telegram gate */}
                <div>
                  {stepLabel(showCity ? 6 : 5, 'Notifications')}
                  <label className="mb-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <span>
                      <span className="block text-sm font-semibold">Telegram + email</span>
                      <span className="mt-1 block text-xs text-white/65">
                        {quote && !quote.email_alerts_available
                          ? 'Email delivery is currently unavailable. You can still use Telegram.'
                          : 'Also send the booking alert to your verified account email.'}
                      </span>
                    </span>
                    <span className="shrink-0">
                      <input type="checkbox" role="switch" aria-label="Telegram and email notifications"
                        checked={emailNotifications} disabled={!quote?.email_alerts_available || saving}
                        onChange={(event) => setEmailNotifications(event.target.checked)} className="peer sr-only" />
                      <span aria-hidden="true" className="relative block h-6 w-11 rounded-full bg-white/20 transition-colors after:absolute after:left-1 after:top-1 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-accent-500 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-300 peer-disabled:opacity-40" />
                    </span>
                  </label>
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
                          {' '}via {botLabel}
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
                            Alerts are delivered on Telegram — link {botLabel} once with a 6-digit code.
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

                {/* Payment (server-quoted: plan slot → ₹50 per-movie → ₹99 plan) */}
                <div>
                  {stepLabel(showCity ? 7 : 6, 'Payment')}
                  {quoteLoading ? (
                    <div className="flex items-center gap-2 text-xs text-white/50 py-2">
                      <RefreshCw size={14} className="animate-spin" /> Checking the price…
                    </div>
                  ) : quote?.mode === 'free' ? (
                    <p className="rounded-xl bg-green-500/10 p-4 text-sm text-green-300">Tracking is free for everyone.</p>
                  ) : quote?.mode === 'plan_slot' ? (
                    <div className="bg-green-500/10 border border-green-500/25 rounded-2xl p-4">
                      <p className="text-sm font-bold text-white flex items-center gap-2">
                        <CheckCircle size={15} className="text-green-400" />
                        Covered by your plan — no charge
                      </p>
                      <p className="text-xs text-white/50 mt-1">
                        Tracker {quote.plan?.used + 1} of {quote.plan?.total} · plan valid till{' '}
                        {new Date(quote.plan?.expires_at).toLocaleDateString('en-IN', {
                          day: 'numeric', month: 'short', year: 'numeric',
                        })}
                      </p>
                    </div>
                  ) : quote?.mode === 'pay_per_alert' ? (
                    <div className="bg-black/30 border border-white/10 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm text-white/60 flex items-center gap-1.5">
                          <IndianRupee size={15} className="text-accent-400" />
                          {quote.movie_title} · one-time alert
                        </span>
                        <span className="text-2xl font-black font-display text-white">
                          ₹{(quote.amount_paise / 100).toLocaleString('en-IN')}
                        </span>
                      </div>

                      <p className="text-[11px] text-white/40">
                        Secure checkout · UPI, cards or net banking.{' '}
                        <Link to={refundPolicyPath} className="underline">{refundPolicySummary}</Link>
                      </p>
                    </div>
                  ) : quote?.mode === 'plan_required' ? (
                    <div className="bg-black/30 border border-white/10 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm text-white/60">
                          {quote.offer_name || 'MovieTracker package'} · {quote.plan_days} days
                        </span>
                        <span className="text-2xl font-black font-display text-white">
                          ₹{(quote.plan_price_paise / 100).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="text-[11px] text-white/40">
                        {quote.offer_kind === 'booster'
                          ? 'You have used all tracker slots for this movie. Delete an existing tracker to reuse its slot or add one extra tracker.'
                          : quote.offer_kind === 'extra_movie'
                            ? 'You have used all movie slots in your package. Add this movie with three trackers, or choose another package in My Plans.'
                            : `${quote.plan_trackers} movies with ${quote.trackers_per_movie || 3} trackers per movie. Need more movies? Choose another package in My Plans.`}
                      </p>

                    </div>
                  ) : (
                    <p className="text-[11px] text-white/40">
                      The exact price appears here before you pay anything.
                    </p>
                  )}
                </div>

                {quote && !['plan_slot', 'free'].includes(quote.mode) && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="text-sm text-white/70">
                      Offer code (optional)
                      <input value={couponCode} maxLength={32}
                        onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                        className="glass-input mt-1" autoComplete="off" />
                    </label>
                    {quote.amount_paise > 0 && <label className="text-sm text-white/70">
                      Mobile number
                      <input type="tel" inputMode="numeric" autoComplete="tel-national"
                        value={phone} onChange={(e) => setPhone(e.target.value)}
                        pattern="[0-9]{10}" required className="glass-input mt-1" />
                    </label>}
                    {quote?.discount_paise > 0 && !quoteLoading && !quoteError && (
                      <p className="text-sm text-green-400">Offer applied · ₹{(quote.discount_paise / 100).toFixed(2)} saved</p>
                    )}
                  </div>
                )}
                {quoteError && <p role="alert" className="text-sm text-red-400">{quoteError}</p>}

                {/* Confirm */}
                <div className="pt-1 space-y-3">
                  <button
                    type="submit"
                    disabled={saving || !connected || quoteLoading || !quote || !!quoteError}
                    className="btn-primary w-full justify-center text-base py-4 shadow-neon"
                  >
                    {saving ? (
                      <RefreshCw size={18} className="animate-spin" />
                    ) : !connected ? (
                      <><Bot size={18} /> Connect Telegram to continue</>
                    ) : quoteLoading || !quote ? (
                      <><RefreshCw size={18} className="animate-spin" /> Checking price…</>
                    ) : quote.mode === 'free' || quote.amount_paise === 0 ? (
                      <><CheckCircle size={18} /> Set alert for free</>
                    ) : quote.mode === 'plan_slot' ? (
                      <><CheckCircle size={18} /> Use plan slot — free</>
                    ) : quote.mode === 'pay_per_alert' ? (
                      <><IndianRupee size={18} /> Pay ₹{(quote.amount_paise / 100).toLocaleString('en-IN')}</>
                    ) : (
                      <><IndianRupee size={18} /> {quote.offer_kind === 'booster' ? 'Add tracker' : quote.offer_kind === 'extra_movie' ? 'Add movie' : 'Get package'} — ₹{(quote.plan_price_paise / 100).toLocaleString('en-IN')}</>
                    )}
                  </button>
                  <p className="text-[11px] text-white/40 text-center flex items-center justify-center gap-1.5">
                    <ShieldCheck size={13} className="text-green-400 shrink-0" />
                    {quote?.mode === 'plan_slot'
                      ? 'Scanned every minute · pause or delete anytime'
                      : <>Secure checkout · alert created after payment · <Link to={refundPolicyPath} className="underline">Refund eligibility</Link></>}
                  </p>
                </div>
              </form>
            )}
          </motion.div>
        </Overlay>
      )}
    </AnimatePresence>
  );
}
