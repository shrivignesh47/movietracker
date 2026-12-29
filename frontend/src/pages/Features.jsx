import { Link } from 'react-router-dom';
import {
  Layers, MapPin, Languages, Bell, Timer, Search, Eye, PauseCircle, Smartphone,
  ShieldCheck, ArrowRight, Zap,
} from 'lucide-react';
import { motion } from 'framer-motion';

const FEATURES = [
  {
    icon: Layers,
    title: 'Dual-platform scanning',
    text: 'Every check watches BookMyShow and District together — one tracker, both platforms, no platform picker.',
  },
  {
    icon: MapPin,
    title: 'Theatre-level tracking',
    text: 'Pin an alert to a specific theatre, or open it up to your entire city when you are flexible on venue.',
  },
  {
    icon: Languages,
    title: 'Language & date targeting',
    text: 'Filter by language, format and release date so only the exact show you want triggers the alert.',
  },
  {
    icon: Bell,
    title: 'Instant Telegram alerts',
    text: 'The moment bookings open, the Movie_tracker bot pings your Telegram with a direct booking link.',
  },
  {
    icon: Timer,
    title: 'Minute-by-minute checks',
    text: 'Public listings are refreshed once a minute, 24/7 — including the odd-hour openings that sell out fastest.',
  },
  {
    icon: Search,
    title: 'Merged movie search',
    text: 'One search returns results from both platforms, tagged with the source so you always know where it came from.',
  },
  {
    icon: Eye,
    title: 'Honest status notes',
    text: 'We report exactly what we see — not on sale yet, pre-booking not started, temporarily busy — instead of guessing.',
  },
  {
    icon: PauseCircle,
    title: 'Pause or delete anytime',
    text: 'Pause a tracker while plans change, or delete it outright. No lock-in, no cancellation forms.',
  },
  {
    icon: Smartphone,
    title: 'Installable PWA',
    text: 'Add MovieTracker to your home screen from any phone browser and it opens like a native app.',
  },
  {
    icon: ShieldCheck,
    title: 'Privacy-first',
    text: 'We never ask for platform logins or card details, never sell your data, and you can wipe everything anytime.',
  },
];

export default function Features() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <Zap size={12} /> Features
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">
          Everything MovieTracker does
        </h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          Built for one job — getting you to the booking window first — and built to be honest about
          it.
        </p>

        {/* grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
          {FEATURES.map((f, i) => {
            const Icon = f.icon;
            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                className="glass-panel p-5 md:p-6 rounded-3xl"
              >
                <div className="w-10 h-10 rounded-2xl bg-accent-500/15 text-accent-400 border border-accent-500/30 flex items-center justify-center mb-3">
                  <Icon size={19} />
                </div>
                <h2 className="text-base md:text-lg font-bold font-display text-white mb-1.5">
                  {f.title}
                </h2>
                <p className="text-sm text-white/60 leading-relaxed">{f.text}</p>
              </motion.div>
            );
          })}
        </div>

        {/* CTA row */}
        <div className="glass-panel p-6 md:p-8 rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold font-display text-white mb-1">Ready to never miss a show?</h2>
            <p className="text-sm text-white/50 leading-relaxed">
              One-time Doomsday alert · monthly plans for multiple trackers · refund if an alert never fires.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <Link to="/pricing" className="btn-primary inline-flex items-center gap-2">
              See pricing <ArrowRight size={18} />
            </Link>
            <Link to="/how-it-works" className="btn-outline inline-flex items-center gap-2">
              How it works
            </Link>
          </div>
        </div>

        {/* footer note */}
        <p className="text-xs text-white/40 mt-6">Last updated: December 2026</p>
      </div>
    </div>
  );
}
