import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Phone, MapPin, Clock, ArrowRight } from 'lucide-react';
import { settings } from '../api';

export default function Contact() {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    settings.get().then((d) => setInfo(d?.data || null)).catch(() => {});
  }, []);

  const email = info?.contact_email || 'support@movietracker.app';
  const phone = info?.contact_phone || '';
  const address = info?.contact_address || '';

  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto py-10 md:py-16">
        {/* header */}
        <span className="badge bg-accent-500/10 text-accent-400 border-accent-500/30 mb-4">
          <Mail size={12} /> Contact us
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">Contact us</h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          Questions about an alert, a payment or a policy? We usually reply within one working day.
        </p>

        {/* Primary contact */}
        <section className="glass-panel p-6 md:p-8 rounded-3xl mb-5">
          <h2 className="text-lg font-bold font-display text-white mb-3">Reach us directly</h2>
          <div className="space-y-3">
            <a
              href={`mailto:${email}`}
              className="flex items-start gap-3 text-sm md:text-base text-white/60 leading-relaxed group"
            >
              <Mail size={18} className="text-accent-400 mt-0.5 shrink-0" />
              <span>
                <strong className="text-white">Email:</strong>{' '}
                <span className="text-accent-400 group-hover:text-accent-300">{email}</span>
              </span>
            </a>
            {phone && (
              <div className="flex items-start gap-3 text-sm md:text-base text-white/60 leading-relaxed">
                <Phone size={18} className="text-accent-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="text-white">Phone:</strong> {phone}
                </span>
              </div>
            )}
            {address && (
              <div className="flex items-start gap-3 text-sm md:text-base text-white/60 leading-relaxed">
                <MapPin size={18} className="text-accent-400 mt-0.5 shrink-0" />
                <span>
                  <strong className="text-white">Address:</strong> {address}
                </span>
              </div>
            )}
            <div className="flex items-start gap-3 text-sm md:text-base text-white/60 leading-relaxed">
              <Clock size={18} className="text-accent-400 mt-0.5 shrink-0" />
              <span>
                <strong className="text-white">Response time:</strong> We usually reply within one
                working day (Mon–Sat).
              </span>
            </div>
          </div>
        </section>

        {/* General support */}
        <section className="glass-panel p-6 md:p-8 rounded-3xl mb-5">
          <h2 className="text-lg font-bold font-display text-white mb-3">General support</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            App not loading, an alert that looks wrong, trouble linking Telegram, or anything else
            about MovieTracker — email us and we&rsquo;ll get back to you, usually within 24 hours.
          </p>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            <strong className="text-white">What to include in your message:</strong>
          </p>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>The email address you signed up with</li>
            <li>Your alert ID or the movie, city and theatre you were tracking</li>
            <li>Screenshots of anything that looks off</li>
            <li>Your payment <strong className="text-white">txnid</strong> if your question is about a payment</li>
          </ul>
        </section>

        {/* Refunds */}
        <section className="glass-panel p-6 md:p-8 rounded-3xl mb-5">
          <h2 className="text-lg font-bold font-display text-white mb-3">Refunds & cancellations</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            If an alert never fired and bookings genuinely opened without you being notified, you are
            eligible for a full refund. Contact support with your{' '}
            <strong className="text-white">txnid</strong> and proof (a screenshot showing bookings
            opened, plus your alert details). Refunds are processed back to the original payment
            method via PayU within 5–7 working days.
          </p>
          <Link
            to="/cancellation-refunds"
            className="text-accent-400 hover:text-accent-300 inline-flex items-center gap-1.5 text-sm"
          >
            Read the Cancellation &amp; Refunds policy <ArrowRight size={15} />
          </Link>
        </section>

        {/* DMCA */}
        <section className="glass-panel p-6 md:p-8 rounded-3xl mb-5">
          <h2 className="text-lg font-bold font-display text-white mb-3">DMCA notices</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed mb-3">
            Rights holders can send DMCA takedown notices to the email above. Please include the
            identification of the work, the URL of the infringing material, your contact details, a
            good-faith statement and a signature under penalty of perjury. We respond within 48 hours.
          </p>
          <Link
            to="/dmca"
            className="text-accent-400 hover:text-accent-300 inline-flex items-center gap-1.5 text-sm"
          >
            Read the DMCA Policy <ArrowRight size={15} />
          </Link>
        </section>

        {/* Security */}
        <section className="glass-panel p-6 md:p-8 rounded-3xl mb-5">
          <h2 className="text-lg font-bold font-display text-white mb-3">Security</h2>
          <p className="text-sm md:text-base text-white/60 leading-relaxed">
            Found a vulnerability or spotted something suspicious? Email us with the subject line{' '}
            <strong className="text-white">Security</strong> and a description of what you found.
            Please do not share exploit details publicly before we have had a chance to look at them.
            We never ask for your BookMyShow or District passwords, and we never see your card details.
          </p>
        </section>

        <p className="text-sm text-white/50 mb-3">
          Prefer self-serve? Most answers live in the <Link to="/faq" className="text-accent-400 hover:text-accent-300">FAQ</Link>.
        </p>

        {/* footer note */}
        <p className="text-xs text-white/40">Last updated: December 2026</p>
      </div>
    </div>
  );
}
