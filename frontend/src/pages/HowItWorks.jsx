import { Link } from 'react-router-dom';
import {
  Search, MapPin, Bot, RefreshCw, Bell, ArrowRight, Sparkles, AlertTriangle, CheckCircle,
} from 'lucide-react';
import { motion } from 'framer-motion';

const STEPS = [
  {
    icon: Search,
    title: 'Search your movie',
    text: 'One search across both platforms — BookMyShow and District listings merged together, for any Indian city.',
  },
  {
    icon: MapPin,
    title: 'Pick theatre, language & date',
    text: 'Track one specific show at your favourite theatre, or watch the whole city if you are flexible.',
  },
  {
    icon: Bot,
    title: 'Connect Telegram',
    text: 'Link the Movie_tracker bot with a one-time 6-digit OTP. One chat, one account, done in 30 seconds.',
  },
  {
    icon: RefreshCw,
    title: 'We scan every minute',
    text: 'Our scanner checks public listings on both platforms once a minute, around the clock, while you sleep.',
  },
  {
    icon: Bell,
    title: 'Instant alert',
    text: 'The second bookings open, you get a Telegram alert with a direct link to book on the official platform.',
  },
];

export default function HowItWorks() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <Sparkles size={12} /> How it works
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">
          How MovieTracker works
        </h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          Five steps between you and the booking window — set a tracker once, then let the scanner do
          the 3 AM refreshing.
        </p>

        {/* steps */}
        <div className="space-y-4 mb-8">
          {STEPS.map((step, i) => {
            const Icon = step.icon;
            return (
              <motion.section
                key={i}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                className="glass-panel p-6 md:p-8 rounded-3xl flex items-start gap-4 md:gap-5"
              >
                <div className="w-11 h-11 rounded-2xl bg-accent-500/15 text-accent-400 flex items-center justify-center shrink-0 border border-accent-500/30">
                  <Icon size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-accent-400 bg-accent-500/10 border border-accent-500/30 rounded-full px-2 py-0.5">
                      Step {i + 1}
                    </span>
                    <h2 className="text-lg font-bold font-display text-white">{step.title}</h2>
                  </div>
                  <p className="text-sm md:text-base text-white/60 leading-relaxed">{step.text}</p>
                </div>
              </motion.section>
            );
          })}
        </div>

        {/* sample alert mock */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-1">What you get</h2>
          <p className="text-sm text-white/50 leading-relaxed mb-5">
            A real alert looks like this — straight to your Telegram, with the booking link inside.
          </p>
          <div className="max-w-sm rounded-3xl bg-gradient-to-br from-accent-500/15 to-white/5 border border-accent-500/40 p-5 shadow-neon">
            <p className="text-sm font-black text-accent-400 font-display tracking-wide mb-3">
              🚨 TICKETS OPEN NOW
            </p>
            <p className="text-base md:text-lg font-bold text-white font-display mb-1">
              Avengers: Doomsday
            </p>
            <p className="text-sm text-white/60 leading-relaxed">
              PVR ICON: Infiniti Mall, Andheri
              <br />
              Saturday, 9:30 AM · Hindi 2D
            </p>
            <div className="mt-4 pt-4 border-t border-white/10">
              <span className="text-sm font-bold text-accent-400">Book now →</span>
              <span className="text-xs text-white/40 ml-2">opens BookMyShow</span>
            </div>
          </div>
        </motion.section>

        {/* honesty note */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3 flex items-center gap-2">
            <CheckCircle size={18} className="text-accent-400" /> We show you the exact status
          </h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            No guessing, no fake urgency. If the platforms say something specific, that is exactly
            what your tracker shows:
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            <span className="badge bg-white/5 text-white/60 border-white/10">pre-booking not started</span>
            <span className="badge bg-white/5 text-white/60 border-white/10">temporarily busy</span>
            <span className="badge bg-white/5 text-white/60 border-white/10">not on sale yet</span>
            <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30">on sale</span>
          </div>
          <p className="text-sm md:text-base text-white/60 leading-relaxed flex items-start gap-2">
            <AlertTriangle size={16} className="text-accent-400 mt-0.5 shrink-0" />
            Alerts are best-effort notifications, never a guarantee of seat availability — you still
            book and pay yourself on BookMyShow or District.
          </p>
        </motion.section>

        {/* CTA */}
        <div className="flex flex-wrap gap-3 mb-6">
          <Link to="/pricing" className="btn-primary inline-flex items-center gap-2">
            See pricing <ArrowRight size={18} />
          </Link>
          <Link to="/faq" className="btn-outline inline-flex items-center gap-2">
            Read the FAQ
          </Link>
        </div>

        {/* footer note */}
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
