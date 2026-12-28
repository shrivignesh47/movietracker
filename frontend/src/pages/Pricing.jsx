import { Link } from 'react-router-dom';
import { Rocket, Check, Tag, ShieldCheck, ArrowRight, HelpCircle, Flame } from 'lucide-react';
import usePublicPricing from '../usePublicPricing';
import { motion } from 'framer-motion';
import { formatPlanPrice, refundPolicyPath, refundPolicySummary } from '../trackerOffers';

const DOOMSDAY_POINTS = [
  'Watches for new Avengers: Doomsday shows',
  'Scans both BookMyShow and District',
  'Theatre + language targeting',
  'Instant Telegram alert when bookings open',
  'One-time payment — no subscription',
];

const PLAN_POINTS = [
  'All features: dual-platform scans, minute-by-minute checks, Telegram alerts',
  'Manual renewal',
  'Coupon codes accepted at checkout',
];

export default function Pricing() {
  const { doomsday, doomsdayOriginal, packages, planVisible, freeAccess, loading, failed } = usePublicPricing();
  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <Flame size={12} /> Pricing
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">
          Simple pricing. No surprises. 🔥
        </h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          Pay in Indian Rupees (₹) through secure checkout — we never see your card details. Every price is
          shown to you before you pay.
        </p>

        {/* plan cards */}
        <div className="grid md:grid-cols-2 gap-5 mb-8 items-start">
          {/* Card A — highlighted */}
          {!freeAccess && doomsday && <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="glass-panel border-accent-500/40 p-6 md:p-8 rounded-3xl relative"
          >
            <span className="badge bg-accent-500/15 text-accent-400 border-accent-500/40 absolute -top-3 left-6 md:left-8">
              SINGLE MOVIE
            </span>
            <div className="w-11 h-11 rounded-2xl bg-accent-500/15 text-accent-400 border border-accent-500/30 flex items-center justify-center mb-4 mt-2">
              <Rocket size={20} />
            </div>
            <h2 className="text-lg font-bold font-display text-white mb-1">
              Avengers: Doomsday alert
            </h2>
            <p className="text-sm text-white/50 mb-4">For fans tracking one release</p>
            <p className="text-4xl font-black font-display text-white mb-1">
              {doomsdayOriginal && <del className="mr-2 text-xl text-white/50">{doomsdayOriginal}</del>}{doomsday} <span className="text-sm font-bold text-white/50">one-time</span>
            </p>
            <p className="text-xs text-white/40 mb-5">Pay once. Your tracker runs until it fires.</p>
            <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed mb-6">
              {DOOMSDAY_POINTS.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
            <Link to="/?alert=doomsday" className="btn-primary w-full">Set my Doomsday alert</Link>
          </motion.div>}

          {freeAccess && <div className="glass-panel p-6 md:p-8 rounded-3xl">
            <h2 className="text-lg font-bold font-display text-emerald-300 mb-1">Tracking is currently free for everyone</h2>
            <p className="text-sm text-white/60 mb-5">Pick any movie and theatre. There is nothing to pay.</p>
            <Link to="/#tracker" className="btn-primary w-full">Set a free alert</Link>
          </div>}
          {!freeAccess && !planVisible && (loading || failed) && <p role="status" className="glass-panel p-6 text-white/65">
            {loading ? 'Loading published plans…' : 'Published plans are temporarily unavailable.'}
          </p>}
          {planVisible && packages.map((item) => <motion.div key={item.id}
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="glass-panel p-6 md:p-8 rounded-3xl relative"
          >
            <span className="badge bg-white/5 text-white/60 border-white/10 absolute -top-3 left-6 md:left-8">
              TRACKING PLAN
            </span>
            <div className="w-11 h-11 rounded-2xl bg-accent-500/15 text-accent-400 border border-accent-500/30 flex items-center justify-center mb-4 mt-2">
              <ShieldCheck size={20} />
            </div>
            <h2 className="text-lg font-bold font-display text-white mb-1">{item.name}</h2>
            <p className="text-sm text-white/50 mb-4">For fans tracking more than one release</p>
            <p className="text-4xl font-black font-display text-white mb-1">
              {formatPlanPrice(item.price_paise)} <span className="text-sm font-bold text-white/50">for {item.days} days</span>
            </p>
            <p className="text-xs text-white/50 mb-5">{item.movies} movies · 3 trackers per movie</p>
            <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed mb-6">
              {PLAN_POINTS.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
            <Link to={`/subscription?checkout=1&package=${encodeURIComponent(item.id)}`} className="btn-primary w-full">View plan</Link>
          </motion.div>)}
        </div>

        {/* notes */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="glass-panel p-6 md:p-8 rounded-3xl mb-5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <Tag size={17} className="text-accent-400 mt-0.5 shrink-0" />
            <p className="text-sm md:text-base text-white/60 leading-relaxed">
              <strong className="text-white">Per-movie prices</strong> set by us may apply to
              blockbuster releases — you always see the exact price before paying.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <Check size={17} className="text-accent-400 mt-0.5 shrink-0" />
            <p className="text-sm md:text-base text-white/60 leading-relaxed">
              <strong className="text-white">Have an offer code?</strong> Apply it on MovieTracker before continuing to checkout.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck size={17} className="text-accent-400 mt-0.5 shrink-0" />
            <p className="text-sm md:text-base text-white/60 leading-relaxed">
              {refundPolicySummary} See the{' '}
              <Link to={refundPolicyPath} className="text-accent-400 hover:text-accent-300">
                Cancellation &amp; Refunds policy
              </Link>
              .
            </p>
          </div>
        </motion.section>

        <p className="text-sm text-white/60 leading-relaxed mb-6">
          <HelpCircle size={15} className="text-accent-400 inline mr-1.5 -mt-0.5" />
          Not sure which to pick? The{' '}
          <Link to="/faq" className="text-accent-400 hover:text-accent-300 inline-flex items-center gap-1">
            FAQ <ArrowRight size={14} />
          </Link>{' '}
          answers the common questions — or <Link to="/contact" className="text-accent-400 hover:text-accent-300">contact us</Link>.
        </p>

        {/* footer note */}
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
