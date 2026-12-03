import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2, XCircle, RefreshCw, ArrowRight, Bell, ShieldCheck, Loader2,
} from 'lucide-react';
import { payments } from '../api';
import { motion } from 'framer-motion';

// Landing spot after PayU: payu-return already recorded the hash-verified
// status; this page asks the backend to settle + activate (alert created /
// plan started) and shows the outcome. Polls while PayU is still thinking.
export default function PaymentResult() {
  const [params] = useSearchParams();
  const txnid = params.get('txnid') || '';
  const reported = params.get('status') || '';

  const [state, setState] = useState('verifying'); // verifying | success | failure | waiting | denied
  const [detail, setDetail] = useState(null);
  const [message, setMessage] = useState('');
  const attempts = useRef(0);
  const timer = useRef(null);

  useEffect(() => {
    let alive = true;

    const run = async () => {
      if (!txnid) {
        setState('denied');
        setMessage('Missing transaction id.');
        return;
      }
      const { data, error } = await payments.verify(txnid);
      if (!alive) return;

      if (error) {
        if (error.error === 'Sign in required') {
          setState('denied');
          setMessage('Sign in with the account you paid with to confirm this payment.');
          return;
        }
        if (error.error === 'Payment not found' || error.error === 'Not your payment') {
          setState('denied');
          setMessage(error.error === 'Not your payment'
            ? 'This payment belongs to a different account.'
            : 'We could not find this payment.');
          return;
        }
        // transient backend issue → keep polling a few times
      }

      if (data?.unconfirmed) {
        attempts.current += 1;
        if (attempts.current >= 10) {
          setState('waiting');
          setMessage('PayU has not confirmed this payment yet. It usually settles in a few seconds — check again shortly or contact support with your txn id.');
          return;
        }
        timer.current = setTimeout(run, 2500);
        return;
      }

      if (data?.status === 'success') {
        setDetail(data);
        setState('success');
        return;
      }
      if (data?.status === 'failure' || data?.status === 'expired') {
        setState('failure');
        setMessage(data.status === 'expired'
          ? 'This payment session expired before it completed.'
          : 'The payment did not go through. You have not been charged.');
        return;
      }
      if (data?.status === 'pending' || reported === 'pending') {
        attempts.current += 1;
        if (attempts.current >= 10) {
          setState('waiting');
          setMessage('Your payment is still pending confirmation from the bank.');
          return;
        }
        timer.current = setTimeout(run, 2500);
        return;
      }

      setState('waiting');
      setMessage('Could not confirm the payment yet — try again in a moment.');
    };

    run();
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txnid]);

  const retry = () => {
    attempts.current = 0;
    setState('verifying');
    setMessage('');
    payments.verify(txnid).then(({ data }) => {
      if (data?.status === 'success') {
        setDetail(data);
        setState('success');
      } else if (data?.status === 'failure' || data?.status === 'expired') {
        setState('failure');
        setMessage('The payment did not go through. You have not been charged.');
      } else {
        setState('waiting');
        setMessage('Still unconfirmed — try again shortly.');
      }
    });
  };

  const activated = detail?.activated;
  const isPlan = detail?.payment?.product_type === 'plan';
  const movieTitle = detail?.payment?.alert_payload?.movie_title;

  return (
    <div className="min-h-screen flex items-center justify-center py-16 px-4">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-panel p-8 sm:p-10 rounded-4xl max-w-lg w-full text-center border border-white/15 relative"
      >
        {state === 'verifying' && (
          <>
            <Loader2 size={44} className="text-accent-400 animate-spin mx-auto mb-5" />
            <h1 className="text-2xl font-black font-display mb-2">Confirming your payment…</h1>
            <p className="text-white/50 text-sm">
              Talking to PayU — this takes a few seconds. Don't close this tab just yet.
            </p>
          </>
        )}

        {state === 'success' && (
          <>
            <div className="w-16 h-16 rounded-3xl bg-green-500/15 text-green-400 flex items-center justify-center mx-auto mb-5 shadow-neon">
              <CheckCircle2 size={32} />
            </div>
            <h1 className="text-2xl sm:text-3xl font-black font-display mb-2">
              Payment successful 🎉
            </h1>
            <p className="text-white/50 text-sm mb-6">
              Txn <span className="font-mono text-white/70">{txnid}</span> ·{' '}
              ₹{((detail?.payment?.amount_paise || 0) / 100).toFixed(2)} paid via PayU
            </p>

            {isPlan ? (
              <div className="bg-accent-500/10 border border-accent-500/25 rounded-2xl p-5 mb-6 text-left">
                <p className="font-bold text-white mb-1">MovieTracker subscription confirmed</p>
                <p className="text-sm text-white/60">
                  {movieTitle && 'Your first tracker has been set up. '}
                  {activated?.expires_at
                    ? `Your plan includes ${activated.trackers_total} tracker slots and expires ${new Date(activated.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}.`
                    : 'Visit My Plan for your subscription details.'}
                </p>
              </div>
            ) : (
              <div className="bg-green-500/10 border border-green-500/25 rounded-2xl p-5 mb-6 text-left">
                <p className="font-bold text-white mb-1 flex items-center gap-2">
                  <Bell size={16} className="text-green-400" />
                  Alert is live: {activated?.movie_title || movieTitle || 'your movie'}
                </p>
                <p className="text-sm text-white/60">
                  Scanning BookMyShow & District every minute. The moment bookings open you get a Telegram alert.
                </p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <Link to={isPlan ? '/subscription' : '/alerts'} className="btn-primary flex-1 justify-center">
                {isPlan ? 'View my plan' : 'View my alerts'} <ArrowRight size={18} />
              </Link>
              <Link to="/" className="btn-outline flex-1 justify-center">Back to tracker</Link>
            </div>
            <p className="text-[11px] text-white/40 mt-5 flex items-center justify-center gap-1.5">
              <ShieldCheck size={13} /> Processed by PayU · we never see your card details
            </p>
          </>
        )}

        {state === 'failure' && (
          <>
            <div className="w-16 h-16 rounded-3xl bg-red-500/15 text-red-400 flex items-center justify-center mx-auto mb-5">
              <XCircle size={32} />
            </div>
            <h1 className="text-2xl font-black font-display mb-2">Payment failed</h1>
            <p className="text-white/50 text-sm mb-6">{message}</p>
            <div className="flex flex-col sm:flex-row gap-3">
              <button onClick={retry} className="btn-primary flex-1 justify-center">
                <RefreshCw size={18} /> Check again
              </button>
              <Link to="/pricing" className="btn-outline flex-1 justify-center">Back to pricing</Link>
            </div>
          </>
        )}

        {state === 'waiting' && (
          <>
            <div className="w-16 h-16 rounded-3xl bg-yellow-500/15 text-yellow-400 flex items-center justify-center mx-auto mb-5">
              <RefreshCw size={30} className="animate-spin" />
            </div>
            <h1 className="text-2xl font-black font-display mb-2">Not confirmed yet</h1>
            <p className="text-white/50 text-sm mb-6">{message}</p>
            <p className="text-xs text-white/40 mb-6">
              Txn id: <span className="font-mono text-white/60">{txnid}</span>
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <button onClick={retry} className="btn-primary flex-1 justify-center">
                <RefreshCw size={18} /> Check again
              </button>
              <Link to="/contact" className="btn-outline flex-1 justify-center">Contact support</Link>
            </div>
          </>
        )}

        {state === 'denied' && (
          <>
            <div className="w-16 h-16 rounded-3xl bg-white/10 text-white/60 flex items-center justify-center mx-auto mb-5">
              <ShieldCheck size={30} />
            </div>
            <h1 className="text-2xl font-black font-display mb-2">Confirm payment</h1>
            <p className="text-white/50 text-sm mb-6">{message}</p>
            <div className="flex flex-col sm:flex-row gap-3">
              <Link
                to={`/login?from=${encodeURIComponent(`/payment/result?txnid=${txnid}`)}`}
                className="btn-primary flex-1 justify-center"
              >
                Sign in <ArrowRight size={18} />
              </Link>
              <Link to="/" className="btn-outline flex-1 justify-center">Back to tracker</Link>
            </div>
            {txnid && (
              <p className="text-xs text-white/40 mt-5">
                Txn id: <span className="font-mono text-white/60">{txnid}</span>
              </p>
            )}
          </>
        )}
      </motion.div>
    </div>
  );
}
