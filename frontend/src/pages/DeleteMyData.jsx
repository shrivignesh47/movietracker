import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trash2, ShieldAlert, CheckCircle, ArrowRight, Loader2 } from 'lucide-react';
import { account, supabase } from '../api';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';

// GDPR-style data deletion: one call wipes the account and everything tied
// to it (alerts, Telegram link, plan, payment records), then signs out.
export default function DeleteMyData() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null);
      setChecking(false);
    });
  }, []);

  const handleDelete = async () => {
    if (confirmText !== 'DELETE') {
      toast.error('Type DELETE to confirm');
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await account.deleteMyData();
      if (error) throw new Error(error.error || 'Deletion failed');
      localStorage.removeItem('mt_alerts');
      localStorage.removeItem('mt_vid');
      setDone(true);
      try { await supabase.auth.signOut(); } catch (_) { /* already gone */ }
      toast.success('Your account and data have been deleted');
    } catch (err) {
      toast.error(err.message || 'Deletion failed — please contact support');
    } finally {
      setBusy(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 size={28} className="text-accent-400 animate-spin" />
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center py-16 px-4">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel p-10 rounded-4xl max-w-md w-full text-center border border-white/15"
        >
          <div className="w-16 h-16 rounded-3xl bg-green-500/15 text-green-400 flex items-center justify-center mx-auto mb-5">
            <CheckCircle size={32} />
          </div>
          <h1 className="text-2xl font-black font-display mb-3">MovieTracker account deleted</h1>
          <p className="text-white/50 text-sm mb-7">
            Your MovieTracker account, alerts, Telegram link and local order records were removed. Our payment provider manages its own payment records.
            Thanks for having used MovieTracker.
          </p>
          <Link to="/" className="btn-primary w-full justify-center">
            Back to tracker <ArrowRight size={18} />
          </Link>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <div className="max-w-3xl mx-auto py-10 md:py-16">
        <span className="badge bg-red-500/10 text-red-400 border-red-500/30 mb-4">
          <ShieldAlert size={12} /> Your data
        </span>
        <h1 className="text-3xl md:text-4xl font-black font-display tracking-tight mb-3">
          Delete my data
        </h1>
        <p className="text-white/50 text-sm md:text-base leading-relaxed mb-8 max-w-2xl">
          You can erase everything MovieTracker knows about you, permanently and
          immediately. This cannot be undone.
        </p>

        <section className="glass-panel p-6 md:p-8 rounded-3xl mb-5">
          <h2 className="text-lg font-bold font-display text-white mb-3">What gets deleted</h2>
          <ul className="list-disc list-outside pl-5 text-white/60 text-sm space-y-2 leading-relaxed">
            <li>Your account (email, name, profile)</li>
            <li>Every alert you created — active, paused or triggered</li>
            <li>Your Telegram link and any stored OTP codes</li>
            <li>Your plan and payment records</li>
            <li>Everything else tied to your user id</li>
          </ul>
          <p className="text-xs text-white/40 mt-4">
            Public, aggregated numbers (like the homepage fan counter) contain no
            personal data and are not affected.
          </p>
        </section>

        <section className="glass-panel p-6 md:p-8 rounded-3xl border border-red-500/25">
          <h2 className="text-lg font-bold font-display text-white mb-3">Permanent deletion</h2>
          {user ? (
            <>
              <p className="text-sm text-white/60 leading-relaxed mb-4">
                Signed in as <span className="text-white">{user.email}</span>. Type{' '}
                <span className="font-mono text-red-400">DELETE</span> below to confirm.
              </p>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                className="glass-input mb-4 font-mono"
                autoComplete="off"
              />
              <button
                onClick={handleDelete}
                disabled={busy || confirmText !== 'DELETE'}
                className="btn-primary w-full justify-center bg-gradient-to-r from-red-600 to-red-500 disabled:opacity-40"
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <><Trash2 size={18} /> Delete my account & data</>}
              </button>
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-white/60 leading-relaxed">
                Sign in first — deletion applies to the signed-in account.
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Link to="/login?from=/delete-my-data" className="btn-primary flex-1 justify-center">
                  Sign in <ArrowRight size={18} />
                </Link>
                <Link to="/contact" className="btn-outline flex-1 justify-center">
                  Contact us instead
                </Link>
              </div>
            </div>
          )}
          <p className="text-[11px] text-white/40 mt-4">
            Prefer to keep your account?{' '}
            <Link to="/privacy" className="text-accent-400 hover:underline">Privacy Policy</Link>
            {' '}explains what we store.
          </p>
        </section>

        <p className="text-xs text-white/40 mt-6">
          Trouble deleting? Email us via{' '}
          <Link to="/contact" className="text-accent-400 hover:underline">Contact us</Link>{' '}
          and we'll do it for you within one working day.
        </p>
        <button
          onClick={() => navigate(-1)}
          className="text-xs text-white/40 hover:text-white/70 transition-colors mt-6"
        >
          ← Go back
        </button>
      </div>
    </div>
  );
}
