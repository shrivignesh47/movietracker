import { Link } from 'react-router-dom';
import { FileText, Gavel, AlertTriangle, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';

export default function Terms() {
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <FileText size={12} /> Terms &amp; Conditions
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">Terms &amp; Conditions</h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          The ground rules for using MovieTracker — please read them before you create an alert or buy a plan.
        </p>

        {/* Acceptance */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">1. Acceptance of terms</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            By visiting MovieTracker, creating an alert or purchasing a plan, you agree to these
            Terms &amp; Conditions and to our{' '}
            <Link to="/privacy" className="text-accent-400 hover:text-accent-300">Privacy Policy</Link>.
            If you do not agree, please do not use the service.
          </p>
        </motion.section>

        {/* The service */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">2. The service</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            MovieTracker checks publicly available listings on <strong className="text-white">BookMyShow</strong> and{' '}
            <strong className="text-white">District</strong> roughly once a minute and sends you an
            instant Telegram alert when bookings open for the movie, theatre, city, language or date
            you are tracking.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            Alerts are <strong className="text-white">best-effort notifications, not a guarantee</strong>.
            We do not hold seats, we do not sell tickets, and we cannot guarantee that you will
            receive an alert, that a listing will be detected in time, or that seats will still be
            available when you click through.
          </p>
        </motion.section>

        {/* Accounts */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">3. Accounts</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>You are responsible for the security of your login credentials.</li>
            <li>One Telegram chat can be linked to one account at a time.</li>
            <li>You must be able to enter into a binding agreement under Indian law to use the service.</li>
            <li>Tell us right away if you believe your account has been accessed by someone else.</li>
          </ul>
        </motion.section>

        {/* Acceptable use */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">4. Acceptable use</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            You agree <strong className="text-white">not</strong> to:
          </p>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>
              Scrape our site, API or bot back — no automated harvesting of our listings, alerts or
              other users&rsquo; data.
            </li>
            <li>
              Abuse, overload or attempt to disrupt the website, the Movie_tracker bot or our
              scanning infrastructure.
            </li>
            <li>
              Resell, transfer or commercialise your account, alerts or plan without our written
              permission.
            </li>
            <li>Use the service for any unlawful, misleading or infringing purpose.</li>
          </ul>
        </motion.section>

        {/* Pricing & payments */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">5. Pricing &amp; payments</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed mb-3">
            <li>
              <strong className="text-white">Avengers: Doomsday alert — ₹50 one-time</strong>{' '}
              is sold as a one-time purchase at the price shown at checkout.
            </li>
            <li>
              <strong className="text-white">MovieTracker Plan — ₹99 for 30 days</strong>, covering
              3 movie trackers. An available plan slot can also cover a separately priced movie.
            </li>
            <li>
              We may set per-movie prices for specific blockbuster releases. The exact price is
              always shown to you before you pay.
            </li>
            <li>Coupon codes can be applied on MovieTracker before continuing to PayU.</li>
            <li>All prices are in Indian Rupees (₹) and include applicable taxes unless stated otherwise.</li>
          </ul>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            Payments are processed by <strong className="text-white">PayU</strong> — we never see or
            store your card details. Prices may change with notice; changes do not affect purchases
            you have already made.
          </p>
        </motion.section>

        {/* Refunds */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">6. Refunds</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            If an alert never fired and bookings genuinely opened without you being notified, you get
            a full refund with proof. Once an alert has fired successfully, the purchase is
            non-refundable. Full details live in our{' '}
            <Link to="/cancellation-refunds" className="text-accent-400 hover:text-accent-300">
              Cancellation &amp; Refunds policy
            </Link>.
          </p>
        </motion.section>

        {/* Intellectual property */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">7. Intellectual property</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            The MovieTracker name, logo, website design, code and original content belong to us or
            our licensors. Movie titles, posters and theatre listings belong to their respective
            owners and platforms; we index them only to identify what you asked us to track. See
            also our <Link to="/dmca" className="text-accent-400 hover:text-accent-300">DMCA Policy</Link>.
          </p>
        </motion.section>

        {/* Third-party platforms */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">8. Third-party platforms</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            BookMyShow and District are independent third-party platforms.{' '}
            <strong className="text-white">MovieTracker is not affiliated with, endorsed by or
            connected to BookMyShow or District.</strong> Your use of those platforms is governed by
            their own terms, and you book and pay on them yourself.
          </p>
        </motion.section>

        {/* Limitation of liability */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">9. Limitation of liability</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            To the extent permitted by law, MovieTracker is provided &ldquo;as is&rdquo; without
            warranties of any kind. We are not liable for missed alerts, delayed alerts, seat
            availability, show cancellations, platform outages, or any indirect or consequential
            loss arising from your use of the service. Our total liability for any claim is limited
            to the amount you paid us in the three months before the claim arose.
          </p>
        </motion.section>

        {/* Indemnity */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">10. Indemnity</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            You agree to indemnify and hold MovieTracker, its team and partners harmless from any
            claim, demand or loss arising from your misuse of the service, your breach of these
            terms, or your violation of any third-party rights.
          </p>
        </motion.section>

        {/* Governing law */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">11. Governing law</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            These terms are governed by the laws of <strong className="text-white">India</strong>,
            and the courts at your jurisdiction shall have exclusive jurisdiction over any dispute
            arising out of or relating to these terms or the service.
          </p>
        </motion.section>

        {/* Changes */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">12. Changes to these terms</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            We may update these terms from time to time. The date below shows when they last changed.
            Continuing to use MovieTracker after a change means you accept the updated terms.
          </p>
        </motion.section>

        {/* Contact */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5"
        >
          <h2 className="text-lg font-bold font-display text-white mb-3">13. Contact</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-4">
            Questions about these terms? We are happy to answer — just{' '}
            <Link to="/contact" className="text-accent-400 hover:text-accent-300">contact us</Link>.
          </p>
          <Link to="/contact" className="btn-outline inline-flex items-center gap-2 text-sm">
            <Gavel size={16} /> Contact support <ArrowRight size={16} />
          </Link>
        </motion.section>

        <p className="text-xs text-white/40 flex items-center gap-1.5 mb-3">
          <AlertTriangle size={12} className="text-accent-400" />
          MovieTracker is not affiliated with BookMyShow. We don&rsquo;t sell tickets or hold seats.
        </p>

        {/* footer note */}
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
