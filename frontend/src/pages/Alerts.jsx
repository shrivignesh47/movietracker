import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell, Ticket, Trash2, Pause, Play, Plus,
  Bot, AlertTriangle, CheckCircle, RefreshCw, Calendar, Languages, Search
} from 'lucide-react';
import { alerts, seatAlerts, telegram } from '../api';
import { todayISO } from '../showtimeFilters';
import AlertModal from '../components/AlertModal';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';
import { trackerDeliveryDetails, trackerPhase } from '../trackerStatus';

export default function AlertsPage() {
  const [alertList, setAlertList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [checkingNow, setCheckingNow] = useState(false);
  const [tgStatus, setTgStatus] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);

  // Friendly name everywhere; the @username only where it opens the bot.
  const botHandle = tgStatus?.bot_username || 'Theatre_Movie_tracker_bot';
  const botDisplay = tgStatus?.bot_display_name || 'Movie_tracker';
  const botLabel = `${botDisplay} (@${botHandle})`;

  useEffect(() => {
    loadData();
    const refreshVisibleAlerts = () => {
      if (document.visibilityState === 'visible') refreshList();
    };
    const timer = setInterval(refreshVisibleAlerts, 30_000);
    window.addEventListener('focus', refreshVisibleAlerts);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshVisibleAlerts);
    };
  }, []);

  // Keep the connection state honest while this page is open: a /disconnect
  // sent in Telegram flips the banner here within seconds, no reload needed.
  useEffect(() => {
    return telegram.watchStatus((next, event) => {
      setTgStatus(next);
      if (event === 'disconnected') {
        toast('Disconnected in Telegram — this page updated automatically.', { icon: '🔌' });
      }
    });
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [alertsRes, tgRes] = await Promise.all([
        alerts.list(),
        telegram.status(),
      ]);
      setAlertList(alertsRes.data || []);
      setTgStatus(tgRes?.data || null);
    } catch (err) {
      toast.error('Failed to load alerts');
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = async (id, current) => {
    try {
      const { data, error } = await alerts.toggle(id, !current);
      if (error) throw error;
      setAlertList((list) =>
        list.map((a) => (a.id === id ? { ...a, ...data } : a))
      );
      toast.success(data.status === 'expired' ? 'Tracking ended' : data.is_active ? 'Alert activated' : 'Alert paused');
    } catch (err) {
      toast.error('Failed to toggle alert');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete and stop tracking this alert?')) return;
    try {
      const { error } = await alerts.remove(id);
      if (error) throw error;
      setAlertList((list) => list.filter((a) => a.id !== id));
      toast.success('Alert deleted');
    } catch (err) {
      toast.error('Failed to delete alert');
    }
  };

  const handleCheckNow = async () => {
    setCheckingNow(true);
    try {
      const res = await alerts.check();
      if (res?.data?.skipped) toast('The scanner is already running.');
      else if (res?.data?.queued) toast.success('Booking opened. Telegram delivery is queued.');
      else toast.success('Alerts refreshed.');
      const updated = await alerts.list();
      setAlertList(updated.data || []);
    } catch (err) {
      if (err?.response?.status === 401) {
        toast.error('Sign in to run a manual check — the scanner runs every minute automatically.');
      } else {
        toast.error('Alert check failed or Edge Function not deployed');
      }
    } finally {
      setCheckingNow(false);
    }
  };

  const refreshList = async () => {
    const updated = await alerts.list();
    setAlertList(updated.data || []);
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-accent-500 border-t-transparent rounded-full animate-spin mb-4 mx-auto"></div>
          <p className="text-white/50 text-sm">Loading your alerts…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Top Banner: Telegram Status */}
      {tgStatus?.connected ? (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel p-4 rounded-2xl bg-green-500/10 border-green-500/20 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-green-500/20 text-green-400 flex items-center justify-center shrink-0">
              <CheckCircle size={18} />
            </div>
            <div>
              <p className="text-sm font-bold text-white">
                Telegram Alerts Active <span className="text-xs text-green-400 font-normal">— {botLabel} linked</span>
              </p>
              <p className="text-xs text-white/50">
                Alerts will be delivered instantly to {tgStatus.link?.telegram_username ? `@${tgStatus.link.telegram_username}` : `Chat ID: ${tgStatus.link?.telegram_chat_id}`}
              </p>
            </div>
          </div>
          <Link to="/telegram" className="text-xs font-semibold text-accent-400 hover:underline">
            Manage Bot Settings →
          </Link>
        </motion.div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel p-4 rounded-2xl bg-amber-500/10 border-amber-500/25 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Telegram Not Linked</p>
              <p className="text-xs text-white/50">
                Connect with {botLabel} using a 6-digit OTP to receive instant alerts the second bookings open.
              </p>
            </div>
          </div>
          <Link to="/telegram" className="btn-primary text-xs px-3.5 py-2 flex items-center gap-1.5 shadow-neon">
            <Bot size={14} /> Connect Telegram
          </Link>
        </motion.div>
      )}

      {/* Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-display mb-1">Movie Alerts</h1>
          <p className="text-white/50 text-sm">
            Watching BookMyShow & District 24/7. When bookings open, we alert you within the minute.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={handleCheckNow}
            disabled={checkingNow || alertList.length === 0}
            className="btn-outline text-xs px-3 py-2.5 flex items-center gap-1.5"
            title="Scan ticket listings immediately"
          >
            <RefreshCw size={14} className={checkingNow ? 'animate-spin' : ''} />
            Check Now
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="btn-primary text-sm px-4 py-2.5 flex items-center gap-2 shadow-neon"
          >
            <Plus size={16} /> Add Custom Alert
          </button>
        </div>
      </div>

      {/* Alerts list */}
      {alertList.length === 0 ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="glass-panel p-16 text-center rounded-4xl"
        >
          <div className="w-16 h-16 rounded-3xl bg-white/5 flex items-center justify-center mx-auto mb-5 text-white/30">
            <Bell size={36} />
          </div>
          <h3 className="font-bold text-xl text-white mb-2 font-display">No alerts set yet</h3>
          <p className="text-white/50 text-sm max-w-md mx-auto mb-7">
            Waiting for an upcoming movie like <strong className="text-white">Avengers: Doomsday</strong> at <strong className="text-white">Cinepolis</strong>? Set an alert and we will notify your Telegram the second tickets go live!
          </p>
          <div className="flex flex-wrap gap-3 justify-center">
            <button onClick={() => setShowAddModal(true)} className="btn-primary flex items-center gap-2">
              <Plus size={18} /> Set Pre-Booking Alert
            </button>
            <Link to="/movies" className="btn-outline flex items-center gap-2">
              <Ticket size={18} /> Browse Live Movies
            </Link>
          </div>
        </motion.div>
      ) : (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
          {alertList.map((a) => (
            <AlertCard
              key={a.id}
              alert={a}
              onToggle={handleToggle}
              onDelete={handleDelete}
            />
          ))}
        </motion.div>
      )}

      <SeatAlertList />

      {/* Structured add-alert flow: city → theatre → date → Telegram */}
      <AlertModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        tgStatus={tgStatus}
        refreshTg={() => telegram.status().then((r) => setTgStatus(r?.data || null)).catch(() => {})}
        showCity
        initial={{
          movieTitle: '',
          cityCode: 'hyderabad',
          cityName: 'Hyderabad',
          source: 'bookmyshow',
          suggestions: [],
          showDates: [],
        }}
        onSaved={() => {
          refreshList();
          setShowAddModal(false);
          toast.success("We'll check it for you — you'll get a Telegram message the second bookings open.");
        }}
      />
    </div>
  );
}

const SEAT_STATUS = {
  watching: 'Watching', sending: 'Sending', sent: 'Message sent', uncertain: 'Message may have been sent',
  failed: 'Not delivered', expired: 'Show started',
};

function SeatAlertList() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let active = true;
    seatAlerts.list().then(({ data }) => { if (active) setItems(data ?? []); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!items.length) return null;

  async function remove(id) {
    const { error } = await seatAlerts.remove(id);
    if (error) { toast.error('Could not remove this seat alert.'); return; }
    setItems((current) => current.filter((item) => item.id !== id));
  }

  return <section aria-labelledby="seat-alerts-title">
    <h2 id="seat-alerts-title" className="text-xl font-bold">Good seat alerts</h2>
    <ul className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/5">
      {items.map((item) => {
        const over = item.status === 'watching' && item.show_date < todayISO();
        return <li key={item.id} className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <p className="truncate font-semibold">{item.movie_title}</p>
            <p className="mt-0.5 text-xs text-white/60">
              {[item.theatre_name, new Date(item.show_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
                item.show_time, item.seats === 1 ? '1 seat' : item.seats + ' together'].join(' · ')}
            </p>
            <p className="mt-1 text-xs font-semibold text-white/80">{over ? SEAT_STATUS.expired : SEAT_STATUS[item.status]}</p>
          </div>
          <button type="button" onClick={() => remove(item.id)} className="btn-outline shrink-0 rounded-xl px-3 py-2 text-xs"
            aria-label={'Remove seat alert for ' + item.movie_title}>Remove</button>
        </li>;
      })}
    </ul>
  </section>;
}

function AlertCard({ alert, onToggle, onDelete }) {
  const phase = trackerPhase(alert);
  const active = phase === 'watching';
  const isTriggered = phase === 'triggered';
  const label = {
    triggered: 'Triggered', watching: 'Watching', queued: 'Notification queued',
    paused: 'Paused', expired: 'Tracking ended',
  }[phase];

  return (
    <motion.div
      layout
      className={`glass-panel p-5 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border ${
        isTriggered ? 'border-green-500/40 bg-green-500/5' : active ? 'border-white/10' : 'border-white/5 opacity-60'
      }`}
    >
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
          <h3 className="font-bold text-white text-base truncate">{alert.movie_title}</h3>
          <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
            isTriggered
              ? 'bg-green-500/20 text-green-400 border-green-500/40'
              : active
              ? 'bg-accent-500/20 text-accent-400 border-accent-500/40'
              : 'bg-white/10 text-white/50 border-white/10'
          }`}>
            {label}
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-white/5 text-white/50 border border-white/10">
            BookMyShow + District
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
          <span>📍 {alert.city_name || alert.city_code}</span>
          <span>•</span>
          <span>🎭 {alert.theater_name ? prettyTheater(alert.theater_name) : 'All theaters in city'}</span>
          {alert.language && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-accent-400 font-semibold">
                <Languages size={11} /> {alert.language}
              </span>
            </>
          )}
          {alert.time_window && <span className="capitalize">• {alert.time_window} shows</span>}
          {alert.target_date && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-accent-400 font-semibold">
                <Calendar size={11} /> {alert.target_date}
              </span>
            </>
          )}
          {alert.last_checked_at && (
            <>
              <span>•</span>
              <span className="text-[11px] text-white/40">
                Checked {relTime(alert.last_checked_at)}
              </span>
            </>
          )}
        </div>

        {active && alert.last_check_note && (
          <p className="mt-1.5 text-[11px] text-amber-300/85 flex items-start gap-1.5" title="The scanner ran and reported this">
            <Search size={12} className="mt-0.5 shrink-0" />
            <span>{friendlyNote(alert.last_check_note)}</span>
          </p>
        )}
        {isTriggered && trackerDeliveryDetails(alert).map((detail) => (
          <p key={detail} className="mt-1.5 text-xs text-white/60">{detail}</p>
        ))}
      </div>

      <div className="flex items-center gap-2 self-end sm:self-center">
        {(active || phase === 'paused') && <button
          onClick={() => onToggle(alert.id, active)}
          className={`p-2.5 rounded-2xl transition-all ${
            active
              ? 'bg-amber-500/15 text-amber-400 hover:bg-amber-500/25'
              : 'bg-green-500/15 text-green-400 hover:bg-green-500/25'
          }`}
          title={active ? 'Pause monitoring' : 'Resume monitoring'}
        >
          {active ? <Pause size={18} /> : <Play size={18} />}
        </button>}
        <button
          onClick={() => onDelete(alert.id)}
          className="p-2.5 rounded-2xl text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-colors"
          title="Delete alert"
        >
          <Trash2 size={18} />
        </button>
      </div>
    </motion.div>
  );
}

/** "3 min ago" style freshness — proves the every-minute scanner is alive. */
function relTime(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Older alerts stored a slug ("karpagam-grandplex-sundarapuram") — show it readably. */
function prettyTheater(name) {
  if (!name.includes('-')) return name;
  return name
    .split('-')
    .map((w) => (w.length > 2 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/** Translate the scanner's raw note into something a user can act on. */
function friendlyNote(note) {
  const map = {
    'movie not found in BMS listing':
      "Not in BookMyShow's list for this city yet — we keep checking every minute.",
    'booking not open yet': "Listed on BookMyShow, but bookings haven't opened yet.",
    'target theater not on sale yet':
      'Bookings are open in this city, but not at your theatre yet.',
    'no district movie id': "We couldn't pin this movie on District yet — still checking.",
    'no cinemas listed': 'District lists the movie, but no cinemas with shows yet.',
    'bms page not found': "BookMyShow's page for this movie isn't live yet — still checking.",
    'no showtimes payload': "BookMyShow hasn't published showtimes yet.",
    'bms regions unavailable': 'BookMyShow is unreachable right now — retrying next minute.',
    'bms does not cover': 'BookMyShow does not operate in this city.',
  };
  for (const [k, v] of Object.entries(map)) {
    if (note.startsWith(k)) return v;
  }
  return `Last check: ${note}`;
}
