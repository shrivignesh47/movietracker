import { useState, useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Eye, EyeOff, ArrowRight, ChevronRight } from 'lucide-react';
import { auth, supabase } from '../api';
import { toast } from 'react-hot-toast';
import { motion } from 'framer-motion';

export default function Login({ onAdminSignIn } = {}) {
  const [searchParams] = useSearchParams();
  const requestedMode = searchParams.get('mode');
  const [mode, setMode] = useState(onAdminSignIn || !['signup', 'recover'].includes(requestedMode) ? 'login' : requestedMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [offersByEmail, setOffersByEmail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingEmail, setPendingEmail] = useState('');
  const [resending, setResending] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const from = searchParams.get('from') || '/';
  const returnTo = /^\/(?![\/\\])/.test(from) && !/[\\\u0000-\u001f]/.test(from) ? from : '/';

  useEffect(() => {
    if (onAdminSignIn) return;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session && !['recover', 'recovery-sent'].includes(mode)) navigate(returnTo, { replace: true });
    });
  }, [navigate, returnTo, onAdminSignIn, mode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!onAdminSignIn && mode === 'recover') {
      setLoading(true);
      try {
        const { error } = await auth.requestPasswordReset(email);
        if (error && error.code !== 'user_not_found') throw error;
        setMode('recovery-sent');
      } catch {
        toast.error('Could not request a reset link right now. Please try again shortly.');
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!email || !password) {
      toast.error('Email and password are required');
      return;
    }
    if (!onAdminSignIn && mode === 'signup' && !name) {
      toast.error('Please enter your name');
      return;
    }
    setLoading(true);
    try {
      if (onAdminSignIn || mode === 'login') {
        const { error } = await auth.login(email, password);
        if (error) throw error;
        if (onAdminSignIn) await onAdminSignIn();
        else {
          toast.success('Welcome back!');
          navigate(returnTo, { replace: true });
        }
      } else {
        const { error, data } = await auth.signup(email, password, name, offersByEmail);
        if (error) throw error;
        if (data?.session) {
          navigate(returnTo, { replace: true });
          return;
        }
        setPendingEmail(email.trim());
        setMode('login');
      }
    } catch (err) {
      if (err.code === 'email_not_confirmed') setPendingEmail(email.trim());
      else if (err.code === 'email_address_not_authorized') {
        toast.error('Verification email is unavailable for this address. Contact MovieTracker support.');
      } else toast.error(err.message || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  async function resendConfirmation() {
    setResending(true);
    try {
      const { error } = await auth.resendConfirmation(pendingEmail);
      if (error) throw error;
      toast.success('Confirmation requested. Check your inbox and spam folder.');
    } catch (error) {
      toast.error(error.status === 429
        ? 'Please wait a moment before requesting another email.'
        : 'Could not resend the confirmation email. Contact MovieTracker support if this continues.');
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="min-h-screen bg-dark-980 flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full"
      >
        <div className="glass-panel p-8 sm:p-12 mx-auto animate-fade-in relative">
          <button
            onClick={() => navigate('/')}
            className="absolute top-5 right-5 text-xs font-semibold text-white/40 hover:text-accent-400 transition-colors bg-white/5 border border-white/10 rounded-full px-3.5 py-1.5"
          >
            Skip → Tracker
          </button>
          <div className="text-center mb-10">
            <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-accent-500 to-cinema-600 flex items-center justify-center mx-auto mb-5 shadow-neon">
              <Mail size={34} stroke={2.5} />
            </div>
            <h1 className="text-3xl font-bold tracking-tight font-display mb-2">
              {onAdminSignIn ? 'Superadmin sign in' : mode === 'recover' ? 'Reset your password'
                : mode === 'recovery-sent' ? 'Check your email' : mode === 'login' ? 'Welcome back' : 'Create account'}
            </h1>
            <p className="text-white/50 text-sm">
              {onAdminSignIn ? 'Sign in with your authorized MovieTracker account' : mode === 'login'
                ? 'Sign in to sync your alerts across devices'
                : mode === 'recover' ? 'Enter the email address you use for MovieTracker.'
                : mode === 'recovery-sent' ? 'If an account exists for that address, we sent a reset link.'
                : 'Optional — the tracker works without an account'}
            </p>
          </div>

          {location.state?.passwordUpdated && <p role="status" className="mb-4 text-sm text-emerald-300">
            Password updated. Sign in with your new password.
          </p>}
          {mode !== 'recovery-sent' && <form onSubmit={handleSubmit} className="space-y-5">
            {!onAdminSignIn && mode === 'signup' && (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-white/40 uppercase tracking-wider">Full name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="John Doe"
                  className="glass-input"
                />
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor="login-email" className="text-xs font-semibold text-white/40 uppercase tracking-wider">Email address</label>
              <input
                type="email" id="login-email" autoComplete="username" required
                value={email}
                onChange={(e) => { setEmail(e.target.value); setPendingEmail(''); }}
                placeholder="you@example.com"
                className="glass-input"
              />
            </div>
            {mode !== 'recover' && <div className="space-y-2">
              <label htmlFor="login-password" className="text-xs font-semibold text-white/40 uppercase tracking-wider">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'} id="login-password" autoComplete={onAdminSignIn || mode === "login" ? "current-password" : "new-password"} required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="glass-input pr-12"
                />
                <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-controls="login-password"
                  className="absolute inset-y-0 right-1 flex items-center px-3 text-white/60 hover:text-white"
                  onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>}

            {!onAdminSignIn && mode === 'login' && <button type="button"
              onClick={() => { setPendingEmail(''); setMode('recover'); }}
              className="text-sm font-semibold text-accent-300 underline">Forgot password?</button>}
            {!onAdminSignIn && mode === 'signup' && <label className="flex items-center gap-2 text-sm text-white/75">
              <input type="checkbox" checked={offersByEmail} onChange={(event) => setOffersByEmail(event.target.checked)} />
              Email me MovieTracker offers and announcements
            </label>}
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? (
                <ArrowRight size={20} className="animate-spin" />
              ) : mode === 'recover' ? 'Send reset link' : onAdminSignIn || mode === 'login' ? (
                <><ArrowRight size={20} /> Sign in</>
              ) : (
                <><ChevronRight size={20} /> Create account</>
              )}
            </button>
          </form>}

          {pendingEmail && <div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/5 p-4 text-sm">
            <p role="status" className="text-amber-200">Email not confirmed. Check your inbox and spam folder for the confirmation link.</p>
            <button type="button" disabled={resending || loading} onClick={resendConfirmation}
              className="mt-2 font-semibold text-accent-300 underline disabled:opacity-50">
              {resending ? 'Requesting email…' : 'Resend confirmation email'}
            </button>
          </div>}

          {!onAdminSignIn && <p className="text-center text-sm text-white/50 mt-8">
            {mode === 'login'
              ? "Don't have an account? "
              : mode === 'signup' ? 'Already have an account? ' : ''}
            <button
              onClick={() => { setPendingEmail(''); setMode(mode === 'login' ? 'signup' : 'login'); }}
              className="text-accent-400 font-semibold hover:text-accent-300 transition-colors ml-1"
            >
              {mode === 'login' ? 'Sign up' : 'Back to sign in'}
            </button>
          </p>}
        </div>
      </motion.div>
    </div>
  );
}
