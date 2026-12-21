import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { passwordRecoveryUser, supabase } from '../api';

export default function ResetPassword() {
  const [recoveryId, setRecoveryId] = useState(passwordRecoveryUser);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryId(session?.user.id ?? null);
      if (event === 'SIGNED_OUT') setRecoveryId(null);
    });
    supabase.auth.getSession().finally(() => {
      if (active) {
        setRecoveryId(passwordRecoveryUser());
        setChecking(false);
      }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  async function savePassword(event) {
    event.preventDefault();
    setError('');
    if (password !== confirmation) {
      setError('Enter the same password in both fields.');
      return;
    }
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!recoveryId || recoveryId !== session?.user.id || recoveryId !== passwordRecoveryUser()) {
        throw new Error('This reset link is no longer valid. Request a new one.');
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) {
        navigate('/', { replace: true, state: { passwordUpdated: true } });
        return;
      }
      navigate('/login', { replace: true, state: { passwordUpdated: true } });
    } catch (failure) {
      setError(failure.message || 'Could not update your password. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return <main className="grid min-h-dvh place-items-center bg-dark-980 p-4">
    <section className="glass-panel w-full max-w-md space-y-5 p-6 sm:p-8">
      <h1 className="text-2xl font-bold">Choose a new password</h1>
      {checking ? <p role="status">Checking the recovery link…</p> : recoveryId ? (
        <form onSubmit={savePassword} className="space-y-4">
          <label className="block text-sm">New password
            <input autoComplete="new-password" required minLength={8} type="password" value={password}
              onChange={(event) => setPassword(event.target.value)} className="glass-input mt-1" />
          </label>
          <label className="block text-sm">Confirm new password
            <input autoComplete="new-password" required minLength={8} type="password" value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)} className="glass-input mt-1" />
          </label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={saving}>{saving ? 'Saving…' : 'Update password'}</button>
        </form>
      ) : <div className="space-y-4">
        <p role="status">This reset link is missing, invalid or expired.</p>
        <Link className="btn-outline px-4 py-2" to="/login?mode=recover">Request a new link</Link>
      </div>}
    </section>
  </main>;
}
