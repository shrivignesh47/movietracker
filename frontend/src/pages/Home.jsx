import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Bell, Zap, MapPin, Languages, Timer, Shield, ArrowRight,
  Send, Film, Ticket, CheckCircle2, Star, ChevronDown, CalendarDays, IndianRupee,
} from 'lucide-react';
import { motion } from 'framer-motion';
import TrackerSection, { getBrowseCity } from '../components/TrackerSection';
import HypeMeter from '../components/HypeMeter';
import { PromotionCards } from '../components/SitePromotions';
import AlertModal from '../components/AlertModal';
import usePublicPricing from '../usePublicPricing';
import { telegram } from '../api';

import { regionalFeatures } from '../regionalFeatures';
import { matchMovie, movieSlug, openMovie } from '../movieNavigation';

const noFeaturedMovies = [];

function ReleaseCountdown({ releaseAt }) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((Date.parse(releaseAt) - now) / 1000));

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= Date.parse(releaseAt)) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [releaseAt]);

  if (!seconds) return <motion.p initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }}
    className="inline-flex items-center gap-2 rounded-xl bg-rose-500/15 px-4 py-3 font-bold text-rose-200"><Film size={18} /> Now released</motion.p>;
  const units = [
    ['Days', Math.floor(seconds / 86400)],
    ['Hours', Math.floor(seconds / 3600) % 24],
    ['Minutes', Math.floor(seconds / 60) % 60],
    ['Seconds', seconds % 60],
  ];

  return <div role="timer" aria-label="Countdown to the India release date"
    className="grid max-w-sm grid-cols-4 gap-2 sm:gap-3">
    {units.map(([label, value]) => (
      <div key={label} className="rounded-xl border border-white/15 bg-black/30 px-1 py-2.5 text-center sm:py-3">
        <div className="text-2xl font-black tabular-nums sm:text-3xl">{String(value).padStart(2, '0')}</div>
        <div className="text-[11px] font-medium text-white/65">{label}</div>
      </div>
    ))}
  </div>;
}

const STATS = [
  { icon: <Zap size={20} />, value: 'Live', label: 'Showtimes fetched on demand' },
  { icon: <Languages size={20} />, value: 'All', label: 'Indian languages covered' },
  { icon: <MapPin size={20} />, value: '8', label: 'Cities · District listings' },
  { icon: <Timer size={20} />, value: 'Instant', label: 'Telegram alert when shows open' },
];

const STEPS = [
  { n: '1', title: 'Pick movie & city', desc: 'Choose your city and movie. Add a specific theatre if you want.' },
  { n: '2', title: 'We monitor listings', desc: 'We check public showtime listings every few minutes for new shows at your theatres.' },
  { n: '3', title: 'Instant Telegram alert', desc: 'Theatre, show time, prices and a direct booking link land in your Telegram the second tickets open.' },
  { n: '4', title: 'You book & pay', desc: 'Tap the link and book yourself on the official platform. You pay for your tickets on the booking platform.' },
];

const FEATURES = [
  { icon: <Bell size={22} />, title: 'Instant alerts', desc: 'Theatre, showtime, price and a direct booking link — the moment bookings open.' },
  { icon: <Film size={22} />, title: 'Every language', desc: 'Telugu, Hindi, Tamil, Malayalam, Kannada, English and more, all in one tracker.' },
  { icon: <Shield size={22} />, title: 'Safe & transparent', desc: 'We never ask for your BookMyShow login or card. You book and pay on the official platform.' },
  { icon: <Ticket size={22} />, title: 'Theatre-level tracking', desc: 'Follow one specific theatre, or any theatre in your city — your choice.' },
  { icon: <Send size={22} />, title: 'Telegram first', desc: 'Alerts delivered to Telegram in seconds, built for first-day-first-show fans.' },
  { icon: <IndianRupee size={22} />, title: 'Simple pricing', desc: 'See the current price before you pay for a tracker or subscription.' },
];

export default function Home() {
  const navigate = useNavigate();
  const { doomsday, doomsdayOriginal, plan, planTrackers, planDays, planVisible, featured: manual = noFeaturedMovies,
    featureMode, freeAccess, loading: featureLoading } = usePublicPricing();
  const [params, setParams] = useSearchParams();
  const [slide, setSlide] = useState(0);
  const [catalogue, setCatalogue] = useState(null);
  const [regional, setRegional] = useState(null);
  const city = catalogue?.city ?? getBrowseCity();
  useEffect(() => {
    if (featureMode !== 'trending' || !catalogue?.list?.length) return;
    let active = true;
    function refresh() {
      regionalFeatures(catalogue.city.code, catalogue.list).then((movies) => {
        if (active) setRegional({ catalogue, movies });
      });
    }
    refresh();
    const timer = window.setInterval(refresh, 5 * 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [catalogue, featureMode]);
  const featured = useMemo(() => {
    if (featureMode === 'hidden') return [];
    if (featureMode === 'trending' && regional?.catalogue === catalogue && regional?.movies.length) return regional.movies;
    return manual;
  }, [featureMode, regional, catalogue, manual]);
  const feature = featured[slide % featured.length];
  const promoMovie = [...featured, ...manual, ...(regional?.catalogue === catalogue ? regional?.movies ?? [] : [])]
    .find((movie) => movie.id === params.get('alert'));
  const promoListing = promoMovie && (matchMovie(catalogue?.list ?? [], promoMovie.slug || movieSlug(promoMovie.title),
    promoMovie.source_movie_id) || (promoMovie.source_movie_id ? promoMovie : null));
  const promoOpen = Boolean(promoMovie);
  useEffect(() => {
    if (featured.length < 2 || promoOpen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setSlide((value) => value + 1), 7000);
    return () => window.clearInterval(timer);
  }, [featured.length, promoOpen]);
  const setPromoOpen = (open) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (open && feature) next.set('alert', feature.id);
    else next.delete('alert');
    return next;
  }, { replace: true });
  const [tgStatus, setTgStatus] = useState(null);

  // Telegram state for the promo's alert modal (same as the movie page).
  useEffect(() => {
    telegram.status().then((r) => setTgStatus(r?.data || null));
  }, []);
  const refreshTg = () => telegram.status().then((r) => setTgStatus(r?.data || null));

  const scrollToTracker = () => {
    document.getElementById('tracker')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen">
      {/* ================= HERO ================= */}
      <section className="relative overflow-hidden pt-12 md:pt-20 pb-14">
        {/* ambient glows */}
        <div className="absolute -top-32 -left-32 w-[480px] h-[480px] bg-accent-600/20 blur-[130px] rounded-full pointer-events-none" />
        <div className="absolute -top-20 right-0 w-[420px] h-[420px] bg-cinema-600/20 blur-[130px] rounded-full pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 relative">
          {featureLoading && <div role="status" aria-label="Loading featured movies"
            className="min-h-[18rem] animate-pulse rounded-3xl border border-white/10 bg-white/5 motion-reduce:animate-none sm:min-h-[24rem]" />}
          {feature && <article key={feature.id} aria-labelledby="movie-feature" className="grid items-center gap-7 rounded-3xl border border-rose-400/20 bg-gradient-to-br from-[#261119] via-[#131016] to-[#101217] p-5 sm:p-8 md:grid-cols-[minmax(0,320px)_1fr] md:gap-12 lg:p-10">
            <div className="relative mx-auto flex aspect-[2/3] w-full max-w-[240px] items-center justify-center overflow-hidden rounded-2xl bg-black/40 shadow-2xl md:max-w-none">
              <Film aria-hidden="true" className="text-white/30" size={38} />
              {feature.poster_url && <img src={feature.poster_url} alt={feature.title + ' theatrical poster'} width="400" height="600"
                fetchPriority="high" className="absolute inset-0 h-full w-full object-contain"
                onError={(event) => { event.currentTarget.hidden = true; }} />}
            </div>
            <div className="min-w-0">
              <p className="mb-3 text-xs font-bold uppercase tracking-widest text-rose-300">
                {feature.regional ? `Trending in ${city.name}` : 'First-day booking alerts'}
              </p>
              <h1 id="movie-feature" className="font-display text-4xl font-black leading-none tracking-tight sm:text-5xl lg:text-7xl">
                {feature.title}
              </h1>
              {feature.release_at && <><p className="mb-3 mt-5 flex items-center gap-2 text-sm font-semibold text-white/85">
                <CalendarDays className="shrink-0 text-rose-300" size={17} aria-hidden="true" />
                India release <time dateTime={feature.release_at}>{new Date(feature.release_at).toLocaleDateString('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' })}</time>
              </p>
              <ReleaseCountdown key={feature.id + feature.release_at} releaseAt={feature.release_at} /></>}
              {feature.regional && <p className="mt-4 text-sm font-semibold text-rose-200">
                {[feature.rating && `★ ${feature.rating.toFixed(1)}/10`, feature.busy > 0 && 'Seats filling at select shows'].filter(Boolean).join(' · ')}
              </p>}
              <p className="mt-5 max-w-lg text-sm leading-relaxed text-white/70 sm:text-base">
                Pick your theatre and get a Telegram alert when tickets open on BookMyShow or District.
              </p>
              {!freeAccess && movieSlug(feature.title) === 'avengers-doomsday' && doomsday && <p className="mt-4 flex items-baseline gap-2" aria-label={`One-time alert price ${doomsday}`}>
                {doomsdayOriginal && <del className="text-white/55">{doomsdayOriginal}</del>}
                <span className="text-2xl font-black text-white">{doomsday}</span>
                <span className="text-xs text-white/65">one-time alert</span>
              </p>}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => setPromoOpen(true)} className="btn-primary justify-center px-5 py-3 text-sm">
                  <Bell size={17} /> Set booking alert <ArrowRight size={17} />
                </button>
                <button type="button" onClick={feature.regional ? () => openMovie(navigate, city.code, feature) : scrollToTracker} className="btn-outline px-5 py-3 text-sm">
                  {feature.regional ? 'See showtimes' : 'Browse movies'} <ChevronDown size={16} />
                </button>
              </div>
            </div>
          </article>}
          {featured.length > 1 && <nav aria-label="Featured movies" className="mt-4 flex flex-wrap gap-2">
            {featured.map((movie, index) => <button key={movie.id} type="button" aria-pressed={movie.id === feature?.id}
              className="btn-outline px-3 py-1.5 text-xs" onClick={() => setSlide(index)}>{movie.title}</button>)}
          </nav>}
          {/* stats strip */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.32 }}
            className="mt-14 grid grid-cols-2 lg:grid-cols-4 gap-4"
          >
            {STATS.map((s) => (
              <div key={s.label} className="glass-panel p-5 rounded-3xl flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-accent-500/15 text-accent-400 flex items-center justify-center flex-shrink-0">
                  {s.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-xl font-black font-display text-white leading-tight">{s.value}</p>
                  <p className="text-xs text-white/50 mt-0.5 leading-snug">{s.label}</p>
                </div>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      <TrackerSection onCatalogue={setCatalogue} />

      {/* ================= LIVE HYPE ================= */}
      <HypeMeter />
      <PromotionCards />

      {/* ================= HOW IT WORKS ================= */}
      <section id="how" className="py-14 md:py-20 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4">
          <motion.div initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <span className="badge bg-white/5 text-white/60 border-white/10 mb-4">
              <Zap size={12} /> How it works
            </span>
            <h2 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-10">
              From bookings open to you holding a ticket.
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {STEPS.map((s, i) => (
              <motion.div
                key={s.n}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className="glass-panel p-6 rounded-3xl relative"
              >
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-accent-500 to-cinema-600 text-white font-black font-display flex items-center justify-center text-lg shadow-neon mb-4">
                  {s.n}
                </div>
                <h3 className="font-bold text-white mb-2 font-display">{s.title}</h3>
                <p className="text-white/50 text-sm leading-relaxed">{s.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= FEATURES ================= */}
      <section className="py-14 md:py-20">
        <div className="max-w-7xl mx-auto px-4">
          <motion.div initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-10">
            <span className="badge bg-white/5 text-white/60 border-white/10 mb-4">
              <Star size={12} /> Features
            </span>
            <h2 className="text-3xl md:text-4xl font-black font-display tracking-tight">
              Everything a first-day fan needs.
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURES.map((f, i) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: (i % 3) * 0.07 }}
                className="glass-panel p-6 rounded-3xl hover:border-accent-500/40 transition-colors group"
              >
                <div className="w-12 h-12 rounded-2xl bg-accent-500/15 text-accent-400 flex items-center justify-center mb-4 group-hover:bg-accent-500 group-hover:text-white transition-all">
                  {f.icon}
                </div>
                <h3 className="font-bold text-white mb-1.5 font-display">{f.title}</h3>
                <p className="text-white/50 text-sm leading-relaxed">{f.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= CTA ================= */}
      <section className="py-14 md:py-20">
        <div className="max-w-7xl mx-auto px-4">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="glass-panel p-10 md:p-16 text-center rounded-4xl relative overflow-hidden"
          >
            <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-accent-600/25 blur-[110px] rounded-full pointer-events-none" />
            <div className="relative">
              <h2 className="text-3xl md:text-5xl font-black font-display tracking-tight mb-4">
                Never miss a first-day-first-show again.
              </h2>
              <p className="text-white/50 max-w-xl mx-auto mb-8">
                Set your movie once. MovieTracker keeps watching in the background, so you don’t have to keep refreshing.
              </p>
              <div className="flex flex-wrap justify-center gap-4">
                <button onClick={scrollToTracker} className="btn-primary">
                  Set an alert <Bell size={20} />
                </button>
                <button onClick={() => navigate('/telegram')} className="btn-outline">
                  <Send size={18} /> Connect Telegram
                </button>
              </div>
              <p className="text-xs text-white/40 mt-6 flex items-center justify-center gap-1.5">
                <CheckCircle2 size={14} className="text-green-400" />{' '}
                <Link to="/pricing" className="hover:text-white/60 transition-colors">
                  {freeAccess ? 'Free booking alerts' : feature && movieSlug(feature.title) === 'avengers-doomsday' && doomsday && `${doomsday} Doomsday alert · `}
                  {planVisible && `${plan} for ${planTrackers} movies over ${planDays} days · `}
                  Missed-alert refunds available
                </Link>
              </p>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Doomsday promo → alert flow (alert activates after verified payment) */}
      <AlertModal
        open={promoOpen}
        onClose={() => setPromoOpen(false)}
        initial={{ movieTitle: promoMovie?.title || '', cityCode: city.code, cityName: city.name,
          source: promoListing?.source, sourceMovieId: promoListing?.source_movie_id, slug: promoListing?.slug,
          altSourceMovieId: promoListing?.alt_movie_id, altSlug: promoListing?.alt_slug }}
        showCity
        prebooking
        tgStatus={tgStatus}
        refreshTg={refreshTg}
      />
    </div>
  );
}
