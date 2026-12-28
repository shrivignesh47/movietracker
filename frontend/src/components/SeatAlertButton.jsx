import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCircle2 } from 'lucide-react';
import { seatAlerts } from '../api';

/** Asks Telegram to say when good seats together open for one show. District maps only. */
export default function SeatAlertButton({ show, movieTitle, seats }) {
  const listing = show.platform === 'district' ? show : show.districtMatch;
  const [state, setState] = useState({ step: 'idle' });
  if (!listing?.sid || !listing.districtContext) return null;

  async function save() {
    setState({ step: 'saving' });
    const { error } = await seatAlerts.create({
      session_id: listing.sid, city: listing.city, date: listing.date, venue_code: String(listing.venueCode),
      event_code: listing.eventCode, district_context: listing.districtContext, show_time: show.time,
      movie_title: movieTitle || show.movieTitle, theatre_name: show.theatre, seats,
    });
    setState(error ? { step: 'error', code: error.code, message: error.error || 'Could not set the seat alert.' } : { step: 'saved' });
  }

  return <section aria-label="Good seat alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
    {state.step === 'saved' ? <p role="status" className="flex items-center gap-2 text-sm text-white/85">
      <CheckCircle2 size={17} className="shrink-0 text-emerald-400" aria-hidden="true" />
      We’ll message you on Telegram if {seats === 1 ? 'a good seat opens' : `${seats} good seats together open`}.
    </p> : <>
      <div className="min-w-0 flex-1 basis-52">
        <p className="text-sm font-semibold">No great {seats === 1 ? 'seat' : `${seats} seats together`} right now</p>
        <p className="mt-0.5 text-xs text-white/60">Get one Telegram message if better ones open for this show.</p>
        {state.step === 'error' && <p role="alert" className="mt-1 text-xs text-amber-300">
          {state.message}{' '}
          {state.code === 'sign_in' && <Link className="underline" to="/login">Sign in</Link>}
          {state.code === 'telegram' && <Link className="underline" to="/telegram">Connect Telegram</Link>}
        </p>}
      </div>
      <button type="button" onClick={save} disabled={state.step === 'saving'} className="btn-outline rounded-xl px-4 py-2.5 text-sm">
        <Bell size={15} aria-hidden="true" /> {state.step === 'saving' ? 'Saving…' : 'Tell me'}
      </button>
    </>}
  </section>;
}
