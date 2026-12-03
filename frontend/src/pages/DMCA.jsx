import { Link } from 'react-router-dom';
import { Copyright, Mail, Clock, ShieldCheck, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';

export default function DMCA() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <Copyright size={12} /> DMCA Policy
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">DMCA Policy</h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          How rights holders can ask MovieTracker to remove or disable access to material they
          believe infringes their copyright — and how we respond.
        </p>

        {/* Overview */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Overview</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            MovieTracker indexes <strong className="text-white">publicly available listing data</strong>{' '}
            from BookMyShow and District — movie titles, showtimes, theatre names and poster images —
            purely so we can identify the movies and theatres you asked us to track and deliver your
            alerts.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We respect intellectual property rights. If you believe material on our site infringes
            your copyright, send us a notice as described below and we will act on it.
          </p>
        </motion.section>

        {/* Notification requirements */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Notification requirements</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            A valid DMCA notification must include all of the following:
          </p>
          <ol className="list-decimal list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              <strong className="text-white">Identification of the work</strong> you claim has been
              infringed (a title, registration number or clear description).
            </li>
            <li>
              <strong className="text-white">Identification of the infringing material</strong> and
              the exact <strong className="text-white">URL</strong> where it appears on our site.
            </li>
            <li>
              <strong className="text-white">Your contact details</strong> — name, organisation,
              email address, phone number and postal address.
            </li>
            <li>
              A <strong className="text-white">good-faith statement</strong> that you have a good
              faith belief that the disputed use is not authorised by the copyright owner, its agent
              or the law.
            </li>
            <li>
              A statement that the information in the notification is{' '}
              <strong className="text-white">accurate</strong>, and under penalty of perjury, that
              you are the copyright owner or authorised to act on the copyright owner&rsquo;s behalf.
            </li>
            <li>
              Your <strong className="text-white">physical or electronic signature</strong> (a typed
              full name is acceptable).
            </li>
          </ol>
        </motion.section>

        {/* Where to send */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Where to send your notice</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-4">
            Send your notification to the email address on our{' '}
            <Link to="/contact" className="text-accent-400 hover:text-accent-300">contact page</Link>, with
            the subject line <strong className="text-white">DMCA</strong> so it reaches the right inbox
            immediately.
          </p>
          <Link to="/contact" className="btn-primary inline-flex items-center gap-2 text-sm">
            <Mail size={18} /> Go to contact page <ArrowRight size={18} />
          </Link>
        </motion.section>

        {/* Response time */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5 border-accent-500/40"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3 flex items-center gap-2">
            <Clock size={18} className="text-accent-400" /> Response time
          </h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We respond to complete notices <strong className="text-white">within 48 hours</strong>.
            Once a notice is accepted, we remove or disable access to the flagged material promptly
            and notify you when it is done.
          </p>
        </motion.section>

        {/* Counter-notification */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Counter-notification</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            If you believe your material was removed by mistake or misidentification, you may send a
            counter-notification to the same address with the subject line{' '}
            <strong className="text-white">DMCA Counter-Notification</strong>. It must identify the
            material that was removed, your contact details, a statement under penalty of perjury
            that you have a good faith belief the material was removed as a result of mistake or
            misidentification, and your consent to the jurisdiction of the courts in India. We will
            forward valid counter-notifications to the original complainant.
          </p>
        </motion.section>

        {/* Repeat infringement */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Repeat infringement</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We handle repeat claims seriously. Accounts that repeatedly trigger valid DMCA notices —
            or that abuse the notice process — may be restricted or terminated.
          </p>
        </motion.section>

        {/* Good-faith statement */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3 flex items-center gap-2">
            <ShieldCheck size={18} className="text-accent-400" /> Good-faith statement
          </h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            MovieTracker indexes public listing data and poster images only to identify movies and
            theatres for the alerts you request. We do not host full movies, sell tickets or hold
            seats. We process good-faith copyright complaints quickly and fairly, and we ask that
            notices be sent in good faith — knowingly making false claims may expose you to liability
            for damages, including costs and legal fees.
          </p>
        </motion.section>

        <p className="text-sm text-white/60 leading-relaxed mb-6">
          Questions about a notice? <Link to="/contact" className="text-accent-400 hover:text-accent-300">Contact us</Link>{' '}
          — we usually reply within one working day (DMCA notices within 48 hours).
        </p>

        {/* footer note */}
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
