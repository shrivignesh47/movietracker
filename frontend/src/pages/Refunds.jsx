import { Link } from 'react-router-dom';
import { RotateCcw, CheckCircle, XCircle, Mail, ArrowRight, AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';

export default function Refunds() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <RotateCcw size={12} /> Refund &amp; Cancellation Policy
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">Cancellation &amp; Refunds</h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          This is the Refund &amp; Cancellation Policy for MovieTracker: how to cancel an alert or
          your plan, and exactly when you get your money back.
        </p>

        {/* Cancel anytime */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Cancel anytime</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              You can <strong className="text-white">pause or delete any alert</strong> anytime from
              the <Link to="/alerts" className="text-accent-400 hover:text-accent-300">Alerts page</Link>.
              Pausing stops the scans; deleting removes the tracker completely.
            </li>
            <li>
              The <strong className="text-white">MovieTracker Plan (₹99 / 30 days)</strong> is a
              one-time payment with <strong className="text-white">no auto-renewal</strong>. When the
              paid access period ends, it simply stops — cancel by not renewing. There is nothing to cancel in
              advance and no recurring charge to worry about.
            </li>
            <li>Unlinking Telegram (send /disconnect in the bot) stops alerts without deleting your trackers.</li>
          </ul>
        </motion.section>

        {/* When you get a refund */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5 border-green-500/30"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3 flex items-center gap-2">
            <CheckCircle size={18} className="text-green-400" /> When you get a refund
          </h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            If your alert <strong className="text-white">never fired</strong> — meaning bookings
            genuinely opened at your theatre/city and you received no Telegram alert — you get a{' '}
            <strong className="text-white">full refund</strong>.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            <strong className="text-white">How to prove it:</strong>
          </p>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              A <strong className="text-white">screenshot showing bookings had opened</strong> on
              BookMyShow or District (with the date/time visible), and
            </li>
            <li>
              your <strong className="text-white">alert details</strong> — the alert ID and the date
              you created it — from the Alerts page.
            </li>
          </ul>
        </motion.section>

        {/* When you don't */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5 border-red-500/30"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3 flex items-center gap-2">
            <XCircle size={18} className="text-red-400" /> When you don&rsquo;t
          </h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              <strong className="text-white">The alert fired successfully.</strong> Once the
              notification has been delivered, the purchase is non-refundable — the service did what
              it promised.
            </li>
            <li>
              <strong className="text-white">Your account was banned for abuse</strong> — scraping,
              bot abuse or other violations of our terms.
            </li>
            <li>
              Unused time on a plan is not refunded pro-rata, except where an alert never fired
              (covered above).
            </li>
          </ul>
        </motion.section>

        {/* How to request */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">How to request a refund</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            Go to the <Link to="/contact" className="text-accent-400 hover:text-accent-300">contact page</Link>{' '}
            and include:
          </p>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed mb-4">
            <li>Your payment <strong className="text-white">txnid</strong> from PayU</li>
            <li>The <strong className="text-white">email address</strong> you used at checkout</li>
            <li>Your <strong className="text-white">alert ID</strong> and the date it was created</li>
            <li>Your proof (screenshot that bookings opened + alert details)</li>
          </ul>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            Approved refunds are processed back to the <strong className="text-white">original
            payment method via PayU within 5–7 working days</strong>. You will get an email when the
            refund is initiated.
          </p>
        </motion.section>

        {/* Plan-specific terms */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">Plan-specific terms</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              <strong className="text-white">MovieTracker Plan — ₹99 / 30 days</strong> covers 3
              movie trackers. One-time payment, no auto-renew.
            </li>
            <li>
              <strong className="text-white">Avengers: Doomsday alert — ₹50 one-time</strong>{' '}
              is refundable in full if the alert never fired and meets the eligibility criteria above.
            </li>
            <li>
              A missed alert on a plan is eligible for review when bookings opened within the active tracking window. Include the plan payment ID when contacting support.
            </li>
            <li>
              Per-movie prices set by the superadmin for specific releases follow the same refund
              rule: full refund if the alert never fires.
            </li>
          </ul>
        </motion.section>

        <p className="text-sm text-white/60 leading-relaxed mb-4">
          <AlertTriangle size={14} className="text-accent-400 inline mr-1.5 -mt-0.5" />
          Remember: MovieTracker is a notification service. We don&rsquo;t sell tickets or hold seats,
          and alerts are best-effort — which is exactly why a never-fired alert is always refunded.
        </p>

        <div className="flex flex-wrap gap-3 mb-6">
          <Link to="/contact" className="btn-primary inline-flex items-center gap-2">
            <Mail size={18} /> Request a refund <ArrowRight size={18} />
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
