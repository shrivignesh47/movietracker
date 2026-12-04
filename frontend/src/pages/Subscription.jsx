import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CreditCard, ShieldCheck } from 'lucide-react';
import { checkout, plans as planApi, supabase } from '../api';
import submitPayment from '../submitPayment';
import { toast } from 'react-hot-toast';

const amount = (paise) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(paise / 100);
const date = (value) => new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
}).format(new Date(value));

export default function Subscription() {
  const [account, setAccount] = useState(undefined);
  const [planResult, setPlanResult] = useState(null);
  const [planError, setPlanError] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [phone, setPhone] = useState('');
  const [offer, setOffer] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [cancelling, setCancelling] = useState(null);
  const [cancelError, setCancelError] = useState('');

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setAccount(data.session?.user ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setAccount(session?.user ?? null));
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, []);

  const accountId = account?.id;
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    setPlanResult(null);
    setPlanError(false);
    supabase.from('plans').select('id,trackers_total,trackers_used,expires_at,cancelled_at')
      .eq('user_id', accountId).order('expires_at', { ascending: false }).limit(50)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setPlanError(true);
        else setPlanResult({ accountId, rows: data });
      });
    return () => { alive = false; };
  }, [accountId, refresh]);

  const code = coupon.trim().toUpperCase();
  useEffect(() => {
    if (!accountId) return;
    setOffer(null);
    setQuoteError('');
    let alive = true;
    const timer = setTimeout(async () => {
      const { data, error } = await checkout.quotePlan(code);
      if (!alive) return;
      if (error || !['plan_slot', 'plan_required'].includes(data?.mode)) {
        setQuoteError(error?.message || error?.error || 'Could not load the subscription offer.');
      } else {
        setOffer({ ...data, code, accountId });
      }
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [accountId, code, refresh]);

  const ready = offer?.accountId === accountId && offer?.code === code && offer?.mode === 'plan_required';
  const plans = planResult?.accountId === accountId ? planResult?.rows : null;

  async function cancelPlan(id) {
    if (!window.confirm('End this plan now? Its movie trackers will stop. Cancellation does not issue a refund.')) return;
    setCancelling(id);
    setCancelError('');
    try {
      const { data, error } = await planApi.cancel(id);
      if (error || !data) throw error || new Error('Plan already ended');
      setRefresh((previous) => previous + 1);
    } catch {
      setCancelError('Could not cancel this plan. Refresh and try again.');
    } finally {
      setCancelling(null);
    }
  }

  async function pay(event) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setPaymentError('');
    try {
      const { data, error } = await checkout.pay({
        subscription: true,
        product_type: 'plan',
        coupon_code: code,
        phone: phone.trim(),
        expected_amount_paise: offer.amount_paise,
        expected_plan_trackers: offer.plan_trackers,
        expected_plan_days: offer.plan_days,
      });
      if (error) throw new Error(error.message || error.error || 'Could not start payment.');
      const payment = await submitPayment(data, phone.trim(), setPaymentError);
      if (payment) {
        setSaving(false);
        setPaymentError('');
        setRefresh((previous) => previous + 1);
        toast.success('Payment confirmed. Your plan is active.');
      }
    } catch (error) {
      setPaymentError(error.message);
      setSaving(false);
      setRefresh((previous) => previous + 1);
    }
  }

  return (
    <div className="mx-auto max-w-4xl py-8 md:py-12">
      <h1 className="text-3xl font-bold">My subscription</h1>
      <p className="mt-2 text-sm text-white/65">Manage your MovieTracker plan and see how many tracker slots you have left.</p>

      {account === undefined && <p role="status" className="mt-5">Checking your session...</p>}
      {account === null && <Link to="/login?from=%2Fsubscription" className="btn-primary mt-6">
        Sign in to view or buy a plan <ArrowRight size={16} />
      </Link>}

      {account && <div className="mt-6 grid items-start gap-5 md:grid-cols-2">
        <section className="glass-panel space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck size={19} className="text-accent-400" /> Your plans</h2>
          {cancelError && <p role="alert" className="text-sm text-amber-300">{cancelError}</p>}
          {planError && <p role="alert" className="text-sm text-amber-300">Could not load your plans.</p>}
          {plans === null && !planError && <p role="status" className="text-sm">Loading plans...</p>}
          {plans?.length === 0 && <p className="text-sm text-white/60">You have no subscriptions yet.</p>}
          {plans?.map((plan) => {
            const active = Date.parse(plan.expires_at) > Date.now();
            const remaining = plan.trackers_total - plan.trackers_used;
            return <div key={plan.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <div className="flex items-center justify-between gap-3 text-sm font-semibold">
                <span>MovieTracker Plan</span>
                <span className={active ? 'text-emerald-300' : 'text-white/50'}>{plan.cancelled_at ? 'Cancelled' : active ? 'Active' : 'Expired'}</span>
              </div>
              <p className="mt-2 text-sm text-white/65">{plan.trackers_used} of {plan.trackers_total} slots used{active ? ' · ' + remaining + ' remaining' : ''}</p>
              <p className="mt-1 text-xs text-white/55">{plan.cancelled_at ? 'Cancelled' : active ? 'Expires' : 'Expired'} {date(plan.cancelled_at || plan.expires_at)} IST</p>
              {active && <button type="button" className="mt-3 text-xs font-semibold text-red-300 hover:text-red-200 disabled:opacity-50"
                disabled={cancelling !== null} onClick={() => cancelPlan(plan.id)}>
                {cancelling === plan.id ? 'Cancelling...' : 'Cancel plan'}
              </button>}
            </div>;
          })}
          <Link to="/" className="btn-outline">Browse movies <ArrowRight size={16} /></Link>
        </section>

        <section className="glass-panel space-y-4 p-5">
          <h2 className="flex items-center gap-2 text-lg font-bold"><CreditCard size={19} className="text-accent-400" /> Buy or renew</h2>
          {offer?.accountId === accountId && offer?.mode === 'plan_slot' ? <p className="text-sm text-white/65">
            Your current plan has {offer.plan.total - offer.plan.used} tracker slots available.
          </p> : <form onSubmit={pay} className="space-y-4">
            <div>
              <p className="text-2xl font-bold">{ready ? amount(offer.amount_paise) : '—'}</p>
              {ready && <p className="mt-1 text-sm text-white/65">{offer.plan_trackers} trackers for {offer.plan_days} days</p>}
              <p className="mt-1 text-xs text-white/55">One payment through PayU. Renew manually.</p>
              {ready && offer.discount_paise > 0 && <p className="mt-1 text-xs text-emerald-300">{amount(offer.discount_paise)} discount applied</p>}
            </div>
            <label className="block text-sm">Offer code (optional)
              <input className="glass-input mt-1" value={coupon} maxLength={32} autoComplete="off" onChange={(event) => setCoupon(event.target.value)} />
            </label>
            <label className="block text-sm">Mobile number for PayU
              <input className="glass-input mt-1" value={phone} type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[0-9]{10}" required
                onChange={(event) => setPhone(event.target.value)} />
            </label>
            {quoteError && <p role="alert" className="text-sm text-amber-300">{quoteError}
              <button type="button" className="ml-2 underline" onClick={() => setRefresh((previous) => previous + 1)}>Retry</button>
            </p>}
            {paymentError && <p role="alert" className="text-sm text-amber-300">{paymentError}</p>}
            <button type="submit" className="btn-primary w-full" disabled={!ready || saving}>
              {saving ? 'Opening PayU...' : ready ? 'Pay ' + amount(offer.amount_paise) + ' with PayU' : 'Continue to PayU'}
            </button>
          </form>}
        </section>
      </div>}
    </div>
  );
}
