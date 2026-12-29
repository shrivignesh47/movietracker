import { Link } from 'react-router-dom';
import { ArrowRight, Info, Heart, Users, HelpCircle } from 'lucide-react';
import { motion } from 'framer-motion';

export default function About() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <Info size={12} /> About us
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">About us</h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          MovieTracker watches BookMyShow and District around the clock and pings your Telegram
          the second bookings open at your theatre — so first-day-first-show fans never miss a window.
        </p>

        {/* Mission */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Our mission</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            Booking windows for big releases open at odd hours — midnight, 6 AM, sometimes with
            no warning at all — and seats are gone within minutes. Our mission is simple:{' '}
            <strong className="text-white">first-day-first-show fans never miss a booking window.</strong>{' '}
            You tell us the movie, city, theatre, language and date. We do the watching. You get the alert.
          </p>
        </motion.section>

        {/* Story */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Why we built it</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            We built MovieTracker because we were tired of refreshing two different apps at 2 AM.
            Bookings for blockbuster releases open unpredictably, sell out in minutes, and with two
            platforms to check — <strong className="text-white">BookMyShow</strong> and{' '}
            <strong className="text-white">District</strong> — it is almost impossible to watch both
            at once.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            So we built a bot that does exactly that: it checks public listings on both platforms
            every single minute and sends an instant Telegram alert the moment tickets go on sale
            at your theatre or in your city. No guesswork, no noise — just the ping you were waiting for.
          </p>
        </motion.section>

        {/* Values */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">What we believe</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              <strong className="text-white">Honest status.</strong> We say exactly what we see —
              &ldquo;not on sale yet&rdquo;, &ldquo;pre-booking not started&rdquo;, &ldquo;temporarily busy&rdquo; —
              instead of guessing or pretending.
            </li>
            <li>
              <strong className="text-white">We never sell seats.</strong> MovieTracker is a
              notification tool only. You book and pay on the official platforms yourself.
            </li>
            <li>
              <strong className="text-white">Privacy-first.</strong> We never ask for your BookMyShow
              or District logins, and we never see your card details.
            </li>
            <li>
              <strong className="text-white">Made in India.</strong> Built for Indian movie fans,
              Indian theatres and Indian ticketing platforms.
            </li>
          </ul>
        </motion.section>

        {/* Team */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">A small, independent team</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            MovieTracker is made by a small, independent team of movie fans and engineers — not a
            corporation, not a ticketing reseller. We answer our own support emails, we ship fixes
            fast, and we care about every alert landing on time.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            Have a question, a bug report or a feature idea? Head to our{' '}
            <Link to="/contact" className="text-accent-400 hover:text-accent-300">contact page</Link>{' '}
            — we usually reply within one working day.
          </p>
        </motion.section>

        {/* CTA row */}
        <div className="flex flex-wrap gap-3 mb-8">
          <Link to="/how-it-works" className="btn-primary inline-flex items-center gap-2">
            See how it works <ArrowRight size={18} />
          </Link>
          <Link to="/faq" className="btn-outline inline-flex items-center gap-2">
            <HelpCircle size={18} /> Read the FAQ
          </Link>
        </div>

        <p className="text-sm text-white/50 flex items-center gap-1.5 mb-3">
          <Users size={14} className="text-accent-400" /> Independent team. Real humans. No seat selling.
        </p>
        <p className="text-sm text-white/50 flex items-center gap-1.5 mb-3">
          <Heart size={14} className="text-accent-400" /> Made with ♥ for movie fans
        </p>

        {/* footer note */}
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
