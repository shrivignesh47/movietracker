import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HelpCircle, ChevronDown, ArrowRight } from 'lucide-react';

const FAQS = [
  {
    q: 'What is MovieTracker?',
    a: 'MovieTracker checks publicly available listings on BookMyShow and District roughly once a minute and sends you an instant Telegram alert the moment bookings open at your theatre or in your city. It is a notification tool — we don\u2019t sell tickets or hold seats.',
  },
  {
    q: 'Which platforms do you track?',
    a: 'Both BookMyShow and District. There is no platform picker to worry about — every tracker scans both platforms on every check, so you never miss a listing on either one.',
  },
  {
    q: 'How fast is the alert?',
    a: 'We scan public listings every minute. In practice that means your Telegram alert lands within seconds of bookings opening — most fans get pinged well before the queue starts moving.',
  },
  {
    q: 'Do I need an account?',
    a: 'Browsing movies and searching listings is free with no sign-in. Sign-in is required only when you want to create an alert, connect Telegram or buy a plan.',
  },
  {
    q: 'How does Telegram linking work?',
    a: 'Open the Movie_tracker bot, generate a 6-digit OTP on our Telegram page, send it to the bot, and your account is linked. One Telegram chat can be linked to one account at a time. Send /disconnect inside the bot anytime to unlink.',
  },
  {
    q: 'How much does it cost?',
    a: 'The Avengers: Doomsday alert is ₹50 one-time (promotional price during the first-day hype). The MovieTracker Plan is ₹99 for 30 days and covers 3 movie trackers. See the full breakdown on the pricing page.',
    link: { to: '/pricing', label: 'See pricing' },
  },
  {
    q: 'How do I pay?',
    a: 'Payments go through PayU in Indian Rupees (₹). Apply any coupon on MovieTracker, then choose a payment method on PayU. We never see or store your card details.',
  },
  {
    q: 'What is your refund policy?',
    a: 'If your alert never fired and bookings genuinely opened without you being notified, you get a full refund with proof. Refunds go back to your original payment method via PayU within 5–7 working days. Once an alert has fired, the purchase is non-refundable.',
    link: { to: '/cancellation-refunds', label: 'Read the refund policy' },
  },
  {
    q: 'Can I cancel or pause an alert?',
    a: 'Yes, anytime. Pause or delete any alert from the Alerts page — pausing stops the scans and deleting removes the tracker completely. The ₹99 plan is a one-time payment for 30 days with no auto-renew, so there is nothing to cancel in advance.',
  },
  {
    q: 'Does it work on mobile?',
    a: 'Yes. MovieTracker is an installable PWA — add it to your home screen from your phone browser and it opens like a native app, with alerts arriving in Telegram just the same.',
  },
  {
    q: 'Do you book tickets for me?',
    a: 'No. We only notify you. BookMyShow and District are independent third-party platforms — you browse, book and pay on the official app or site yourself. MovieTracker is not affiliated with BookMyShow and never holds or sells seats.',
  },
  {
    q: 'Is my data safe?',
    a: 'Yes. We never ask for your BookMyShow or District login credentials, we never see your card numbers (payments are handled by PayU), and we never book on your behalf. We don\u2019t sell or share your data, and you can wipe everything from the Delete my data page anytime.',
    link: { to: '/privacy', label: 'Privacy Policy' },
  },
  {
    q: 'What if the listing says something odd?',
    a: 'We show the exact status instead of guessing: pre-booking not started, rate-limited, not on sale yet, or on sale. Honest status notes mean you always know what the platforms are actually saying.',
  },
  {
    q: 'I have another question — how do I reach you?',
    a: 'Email us from the contact page. We usually reply within one working day.',
    link: { to: '/contact', label: 'Contact us' },
  },
];

export default function FAQ() {
  const [open, setOpen] = useState({});

  const toggle = (i) => setOpen((prev) => ({ ...prev, [i]: !prev[i] }));

  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <HelpCircle size={12} /> FAQ
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">
          Frequently asked questions
        </h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          Everything people ask about tracking, alerts, Telegram and payments — in one place.
        </p>

        {/* accordion */}
        <div className="space-y-3">
          {FAQS.map((item, i) => (
            <section key={i} className="glass-panel rounded-3xl overflow-hidden">
              <button
                type="button"
                onClick={() => toggle(i)}
                aria-expanded={!!open[i]}
                className="w-full flex items-start justify-between gap-4 text-left p-5 md:p-6 hover:bg-white/5 transition-colors"
              >
                <span className="text-sm md:text-base font-bold text-white leading-relaxed">
                  {item.q}
                </span>
                <ChevronDown
                  size={18}
                  className={`text-accent-400 shrink-0 mt-0.5 transition-transform duration-300 ${
                    open[i] ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {open[i] && (
                <div className="px-5 md:px-6 pb-5 md:pb-6 -mt-1 border-t border-white/10 pt-4">
                  <p className="text-sm md:text-base text-white/60 leading-relaxed">
                    {item.a}{' '}
                    {item.link && (
                      <Link
                        to={item.link.to}
                        className="text-accent-400 hover:text-accent-300 inline-flex items-center gap-1"
                      >
                        {item.link.label} <ArrowRight size={14} />
                      </Link>
                    )}
                  </p>
                </div>
              )}
            </section>
          ))}
        </div>

        {/* CTA */}
        <div className="glass-panel p-6 md:p-8 rounded-3xl mt-8 text-center">
          <h2 className="text-lg font-bold font-display text-white mb-2">Still stuck?</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-5 max-w-lg mx-auto">
            We usually reply within one working day — send us your question, your alert ID or your
            txnid and we&rsquo;ll sort it out.
          </p>
          <div className="flex flex-wrap gap-3 justify-center">
            <Link to="/contact" className="btn-primary inline-flex items-center gap-2">
              Contact us <ArrowRight size={18} />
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
