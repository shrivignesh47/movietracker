import { useEffect, useState } from 'react';
import useFilmInfo from '../filmInfo';
import { FilmRating } from './FilmReviews';
import { Bell, Film, Mail, Send } from 'lucide-react';

/** Top of the home page: a film's tickets open and the news reaches Telegram and email, one film after another. */
export default function AlertShowcase({ films, city, paused, onAlert, onTelegram }) {
  const [turn, setTurn] = useState(0);
  const [held, setHeld] = useState(false);
  const film = films[turn % films.length];
  const info = useFilmInfo(films)(film);
  useEffect(() => {
    if (films.length < 2 || paused || held || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => { if (!document.hidden) setTurn((value) => value + 1); }, 6000);
    return () => window.clearInterval(timer);
  }, [films.length, paused, held]);
  const title = film?.title ?? 'Your film';
  return <section aria-labelledby="alert-showcase-title"
    onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHeld(true); }} onPointerLeave={() => setHeld(false)}
    onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
    className="alert-showcase relative isolate mt-4 overflow-hidden sm:mx-4 xl:mx-auto xl:max-w-[78rem] rounded-3xl border border-white/10 bg-[#121317] md:mt-8 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:items-center">
    <div className="p-5 pb-0 md:p-10">
      <h2 id="alert-showcase-title" className="font-display text-[1.7rem] font-extrabold leading-[1.1] tracking-tight sm:text-4xl lg:text-[2.5rem]">
        Tickets open.<br /><span className="text-accent-400">Your phone knows first.</span>
      </h2>
      <p className="mt-2.5 max-w-md text-sm leading-relaxed text-white/70 md:mt-4 md:text-base">
        We watch BookMyShow and District, then send you the theatre, time, price and booking link.
      </p>
      <div className="mt-4 flex flex-wrap gap-2 md:mt-6">
        <button type="button" onClick={() => onAlert(film)} disabled={!film} className="btn-primary px-4 py-2.5 text-sm md:px-5 md:py-3 md:text-base">
          <Bell size={16} aria-hidden="true" /> Set an alert
        </button>
        <button type="button" onClick={onTelegram} className="btn-outline px-3.5 py-2.5 text-sm md:px-5 md:py-3 md:text-base">
          <Send size={16} aria-hidden="true" className="hidden sm:block" /> Connect Telegram
        </button>
      </div>
    </div>

    <div key={film?.title} aria-hidden="true" className="relative flex items-center p-5 sm:p-7 md:min-h-[21rem] md:p-8">
      <div className="relative z-10 w-24 shrink-0 sm:w-36 md:w-44">
        <span className="alert-ring" /><span className="alert-ring" /><span className="alert-ring" />
        <div className="relative grid aspect-[2/3] -rotate-3 place-items-center overflow-hidden rounded-xl border border-white/15 bg-[#0b0c10] md:rounded-2xl">
          <Film size={28} className="text-white/25" />
          {film?.poster_url && <img src={film.poster_url} alt="" className="absolute inset-0 h-full w-full object-cover"
            onError={(event) => { event.currentTarget.hidden = true; }} />}
          <FilmRating info={info} className="absolute left-2 top-2 rounded-lg bg-black/85 px-2 py-1" />
          <span className="alert-open absolute inset-x-0 bottom-0 bg-accent-600 py-1 text-center text-[0.65rem] font-bold text-white md:py-1.5 md:text-sm">Tickets open</span>
        </div>
      </div>
      <div className="relative z-20 -ml-2 min-w-0 flex-1 space-y-2 sm:-ml-5 md:-ml-6 md:space-y-3">
        <div className="alert-note rounded-2xl rounded-bl-md bg-[#1d2733] p-3 shadow-xl shadow-black/40 md:p-4 [--wait:1s]">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#6cc7f5]"><Send size={13} /> Telegram</p>
          <p className="mt-1 truncate text-sm font-bold md:text-base">{title}</p>
          <p className="truncate text-xs text-white/70 md:text-sm">{film?.language ? film.language + ' · ' : ''}Tickets are open in {city.name}</p>
          <p className="mt-2 hidden rounded-lg bg-white/10 py-2 text-center text-sm font-semibold text-[#9bdafa] sm:block">Book tickets</p>
        </div>
        <div className="alert-note rounded-2xl bg-white p-3 text-[#16171c] shadow-xl shadow-black/40 sm:ml-8 md:ml-10 md:p-4 [--wait:1.35s]">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-accent-600"><Mail size={13} /> Email</p>
          <p className="mt-1 truncate text-sm font-bold md:text-base">Tickets open: {title}</p>
        </div>
      </div>
    </div>
  </section>;
}
