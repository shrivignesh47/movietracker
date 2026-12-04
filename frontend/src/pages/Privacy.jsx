import { Link } from 'react-router-dom';
import { ShieldCheck, Trash2, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';

export default function Privacy() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <ShieldCheck size={12} /> Privacy Policy
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">Privacy Policy</h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          We built MovieTracker to watch listings, not to watch you. Here is exactly what we collect,
          what we never touch, and how to delete everything.
        </p>

        {/* Information we collect */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Information we collect</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              <strong className="text-white">Account details</strong> — the email address and name you
              sign up with.
            </li>
            <li>
              <strong className="text-white">Alert preferences</strong> — the movie, city, theatre,
              language and date you ask us to track.
            </li>
            <li>
              <strong className="text-white">Telegram details</strong> — your Telegram chat ID and
              username, but only when you choose to link the Movie_tracker bot.
            </li>
            <li>
              <strong className="text-white">Payment records</strong> — transaction IDs and payment
              status handled by our payment provider.
            </li>
          </ul>
        </motion.section>

        {/* How we use it */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">How we use it</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            We use your data for one purpose: to run the service you asked for. That means scanning
            public listings every minute, matching them against your alert preferences, sending your
            Telegram alert when bookings open, processing payments, and answering your support emails.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We <strong className="text-white">do not sell</strong>, rent or share your personal data
            with advertisers or third parties.
          </p>
        </motion.section>

        {/* What we never collect */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5 border-accent-500/30"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">What we never collect</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              <strong className="text-white">BookMyShow or District login credentials</strong> — we
              never ask for them and you never give them to us.
            </li>
            <li>
              <strong className="text-white">Card numbers</strong> — payments are handled entirely by
              our payment provider. we never see or store card details.
            </li>
            <li>
              <strong className="text-white">Bookings made on your behalf</strong> — we do not book,
              hold or reserve tickets for anyone. Ever.
            </li>
          </ul>
        </motion.section>

        {/* Payments */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Payments</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            All payments are processed by our payment provider in Indian
            Rupees (₹). When you pay, your card or UPI details go directly to the payment provider — MovieTracker
            never sees your card or UPI details. We forward your name, email and checkout mobile number to the payment provider. We store order and alert details to activate purchases and review refund requests.
          </p>
        </motion.section>

        {/* Telegram data */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Telegram data</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            When you link the <strong className="text-white">Movie_tracker</strong> bot with a 6-digit
            OTP, we store your Telegram chat ID (and username, if your Telegram profile has one) so we
            know where to deliver alerts. One chat can be linked to one account. You can unlink at any
            time from the Telegram page or by sending <strong className="text-white">/disconnect</strong>{' '}
            inside the bot — after that we stop messaging you and stop storing the link.
          </p>
          <p className="mt-3 text-sm md:text-base text-white/60 leading-relaxed">
            We keep alert delivery records for troubleshooting and refund review. These include the
            Telegram destination, delivery result, message ID and time, and the time you tap
            Confirm received in Telegram. Account deletion removes these records.
          </p>
        </motion.section>

        {/* Cookies & local storage */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Cookies &amp; local storage</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We use a small cookie and a local-storage ID to keep you signed in, remember your
            preferences and support the concurrent-visitor counter described below. There are no
            advertising or cross-site tracking cookies on this site.
          </p>
        </motion.section>

        {/* Visitors counter */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Visitors counter</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            A random browser ID in local storage lets us count recently active browsers. We update its last-seen time and remove stale entries during subsequent stats requests. We track recent account activity separately when you sign in. Admins see aggregate activity counts.
          </p>
        </motion.section>

        {/* Data retention */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Data retention</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We keep your account and alert data for as long as your account exists, so your trackers
            keep working. Deleting your account removes its MovieTracker records. Our payment provider manages any copies it holds under its own policies.
          </p>
        </motion.section>

        {/* Your rights */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Your rights</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed mb-4">
            <li>
              <strong className="text-white">Access</strong> — ask us what we hold about you.
            </li>
            <li>
              <strong className="text-white">Correction</strong> — fix anything inaccurate.
            </li>
            <li>
              <strong className="text-white">Deletion</strong> — wipe everything, anytime, from the{' '}
              <Link to="/delete-my-data" className="text-accent-400 hover:text-accent-300">Delete my data</Link>{' '}
              page.
            </li>
          </ul>
          <Link
            to="/delete-my-data"
            className="btn-outline inline-flex items-center gap-2 text-sm"
          >
            <Trash2 size={16} /> Delete my data <ArrowRight size={16} />
          </Link>
        </motion.section>

        {/* Changes */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Changes to this policy</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            If we change how we handle data, we will update this page and move the date below. Big
            changes — like a new category of data we collect — will be called out clearly.
          </p>
        </motion.section>

        {/* Contact */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Contact</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            Questions about your data? <Link to="/contact" className="text-accent-400 hover:text-accent-300">Contact us</Link>{' '}
            and we will reply within one working day.
          </p>
        </motion.section>

        <p className="text-xs text-white/40 mb-3">Governing law: India.</p>
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
