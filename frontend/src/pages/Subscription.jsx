import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Bell, CheckCircle2, CreditCard, ShieldCheck, X } from 'lucide-react';
import { checkout, plans as planApi, supabase } from '../api';
import submitPayment from '../submitPayment';
import { toast } from 'react-hot-toast';
import usePublicPricing from '../usePublicPricing';
import { refundPolicyPath } from '../trackerOffers';
import CampaignPreferences from '../components/CampaignPreferences';

const amount = (paise) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR',
}).format(paise / 100);
const date = (value) => new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
}).format(new Date(value));

export default function Subscription() {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const { packages, planVisible, freeAccess, loading: pricingLoading, failed: pricingFailed } = usePublicPricing();
  const [selected, setSelected] = useState(searchParams.get('checkout') === '1');
  const [packageId, setPackageId] = useState(searchParams.get('package') || '');
  const selectedPackage = packages.find((item) => item.id === packageId) ?? packages[0];
  const [legacyCheckout, setLegacyCheckout] = useState(false);
  const [account, setAccount] = useState(undefined);
  const [planResult, setPlanResult] = useState(null);
  const [planError, setPlanError] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [phone, setPhone] = useState('');
  const [offer, setOffer] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [saving, setSaving] = useState(false);
  const [providerOpen, setProviderOpen] = useState(false);
  const checkoutDialog = useRef(null);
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
    const base = (fields) => supabase.from('plans').select(fields)
      .eq('user_id', accountId).order('expires_at', { ascending: false }).limit(50);
    const fields = 'id,trackers_total,trackers_used,expires_at';
    async function loadPlans() {
      let result = await base(fields + ',cancelled_at,trackers_per_movie,offer_name,booster_movie_key,plan_movies(movie_title,movie_key),alerts(movie_title)');
      const canCancel = !['42703', 'PGRST200', 'PGRST204', 'PGRST205'].includes(result.error?.code);
      if (!canCancel) result = await base(fields);
      const { data, error } = result;
      if (!alive) return;
      if (error) setPlanError(true);
      else setPlanResult({ accountId, rows: data, canCancel });
    }
    loadPlans();
    return () => { alive = false; };
  }, [accountId, refresh]);

  const code = coupon.trim().toUpperCase();
  useEffect(() => {
    if (!accountId || !selected || !planVisible || !selectedPackage) return;
    setOffer(null);
    setQuoteError('');
    setLegacyCheckout(false);
    let alive = true;
    const timer = setTimeout(async () => {
      const { data, error } = await checkout.quotePlan(code, selectedPackage.id);
      if (!alive) return;
      const problem = error?.message || error?.error || '';
      if (/movie_title required|valid movie and alert details required/i.test(problem)) {
        setLegacyCheckout(true);
      } else if (error || !['plan_slot', 'plan_required'].includes(data?.mode)) {
        setQuoteError(/coupon/i.test(problem) ? 'This offer code could not be applied.'
          : 'Checkout is temporarily unavailable. Try again in a moment.');
      } else {
        setOffer({ ...data, code, accountId });
      }
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [accountId, code, refresh, selected, planVisible, selectedPackage?.id]);

  const ready = offer?.accountId === accountId && offer?.code === code && offer?.mode === 'plan_required' && (!offer.package_id || offer.package_id === selectedPackage?.id);
  const plans = planResult?.accountId === accountId ? planResult?.rows : null;
  const checkoutOpen = Boolean(accountId && selected && planVisible && selectedPackage);

  useEffect(() => {
    if (hash === '#email-preferences' && account !== undefined) {
      document.getElementById('email-preferences')?.scrollIntoView({ block: 'center' });
    }
  }, [account, hash]);

  useEffect(() => {
    if (!checkoutOpen || providerOpen) return;
    const dialog = checkoutDialog.current;
    dialog.showModal();
    return () => dialog.close();
  }, [checkoutOpen, providerOpen]);

  function closeCheckout() {
    if (saving) return;
    checkoutDialog.current?.close();
    setPaymentError('');
    setSelected(false);
  }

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
        package_id: selectedPackage.id,
        expected_offer_kind: offer.offer_kind || 'plan',
        coupon_code: code,
        phone: phone.trim(),
        expected_amount_paise: offer.amount_paise,
        expected_plan_trackers: offer.plan_trackers,
        expected_plan_days: offer.plan_days,
      });
      if (error) throw new Error(error.message || error.error || 'Could not start payment.');
      if (data.gateway === 'razorpay') {
        checkoutDialog.current?.close();
        setProviderOpen(true);
      }
      const payment = await submitPayment(data, phone.trim(), (message) => {
        setPaymentError(message);
        toast.error(message);
      });
      if (payment) {
        setSaving(false);
        setSelected(false);
        setPaymentError('');
        setRefresh((previous) => previous + 1);
        toast.success('Your package is active.');
      }
    } catch (error) {
      const message = error.message || '';
      setPaymentError(/changed/i.test(message) ? 'Your plan details changed. Review the updated total before paying.'
        : /^(Payment cancelled\.|Your payment is awaiting capture\.|Payment could not be verified\.)/.test(message)
          ? message : 'Could not complete secure checkout. Please try again.');
      setSaving(false);
      setRefresh((previous) => previous + 1);
    } finally {
      setProviderOpen(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl py-9 md:py-14">
      <h1 className="text-4xl font-black tracking-tight">MovieTracker plans</h1>
      <p className="mt-2 max-w-xl text-sm text-white/65">Choose a plan to track booking openings at your favourite theatres.</p>
      <Link to={refundPolicyPath} className="mt-2 inline-block text-sm text-accent-300 underline">Cancellation and refund eligibility</Link>

      <div className={`mt-7 grid items-start gap-6 ${account ? 'md:grid-cols-2' : 'max-w-lg'}`}>
        <section aria-labelledby="available-plans-heading">
          <h2 id="available-plans-heading" className="mb-3 text-lg font-bold">Available plans</h2>
          {freeAccess ? <p className="text-sm text-emerald-300">Tracking is currently free for everyone.</p> : planVisible && packages.length ? <div className="space-y-3">{packages.map((item) => <article key={item.id} className="glass-panel space-y-4 border-accent-500/25 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-accent-500/15 p-2.5 text-accent-300"><Bell size={20} /></span>
              <div><h3 className="font-bold">{item.name}</h3><p className="text-xs text-white/60">One-time payment for {item.days} days</p></div>
            </div>
            <p className="text-3xl font-black">{amount(item.price_paise)}</p>
            <ul className="space-y-2 text-sm text-white/75">
              <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-300" /> {item.movies} movies · 3 trackers per movie</li>
              <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-300" /> BookMyShow and District monitoring</li>
              <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-300" /> Telegram alerts for your theatre</li>
            </ul>
            {item.movie_titles?.trim() && <p className="text-sm text-white/70">
              Eligible movies · {item.movie_titles.trim().split(/\r?\n/).filter((title) => title.trim()).join(', ')}
            </p>}
            {account ? <button type="button" className="btn-primary px-4 py-2.5 text-sm" aria-haspopup="dialog" onClick={() => { setPackageId(item.id); setSelected(true); }} disabled={saving}>
              Continue to checkout <ArrowRight size={16} />
            </button> : account === null ? <Link to={'/login?from=' + encodeURIComponent('/subscription?checkout=1&package=' + item.id)} className="btn-primary px-4 py-2.5 text-sm">
              Sign in to select <ArrowRight size={16} />
            </Link> : null}
          </article>)}</div> : <p role="status" className="text-sm text-white/60">
            {pricingLoading ? 'Loading published plans…' : pricingFailed ? 'Published plans are temporarily unavailable.'
              : 'There are no plans available to purchase right now.'}
          </p>}
        </section>

        {account && <section aria-labelledby="your-plans-heading">
          <h2 id="your-plans-heading" className="mb-3 text-lg font-bold">Your plans</h2>
          <div className="glass-panel space-y-4 p-5 sm:p-6">
            {cancelError && <p role="alert" className="text-sm text-amber-300">{cancelError}</p>}
            {planError && <p className="text-sm text-white/60">Plan history is temporarily unavailable.</p>}
            {plans === null && !planError && <p role="status" className="text-sm">Loading plans...</p>}
            {plans?.length === 0 && <div className="flex items-center gap-3 text-sm text-white/65">
              <ShieldCheck size={19} className="shrink-0 text-accent-400" /> You have no subscriptions yet.
            </div>}
            {plans?.map((plan) => {
              const active = !plan.cancelled_at && Date.parse(plan.expires_at) > Date.now();
              const remaining = plan.trackers_total - plan.trackers_used;
              return <div key={plan.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center justify-between gap-3 text-sm font-semibold">
                  <span>{plan.offer_name || 'MovieTracker Plan'}</span>
                  <span className={active ? 'text-emerald-300' : 'text-white/50'}>{plan.cancelled_at ? 'Cancelled' : active ? 'Active' : 'Expired'}</span>
                </div>
                <p className="mt-2 text-sm text-white/65">{plan.booster_movie_key
                  ? `${plan.trackers_per_movie} ${plan.trackers_per_movie === 1 ? 'extra tracker' : 'trackers'} for the selected movie`
                  : <>{plan.trackers_used} of {plan.trackers_total} {plan.trackers_per_movie ? 'movies used' : 'slots used'}{active ? ' · ' + remaining + ' remaining' : ''}</>}</p>
                {plan.plan_movies?.length > 0 && <ul className="mt-2 space-y-1 text-xs text-white/70">
                  {plan.plan_movies.map((movie) => {
                    const used = plan.alerts?.filter((alert) =>
                      alert.movie_title.toLowerCase().replace(/[^a-z0-9]/g, '') === movie.movie_key).length ?? 0;
                    return <li key={movie.movie_key} className="flex justify-between gap-2">
                      <span>{movie.movie_title}</span>
                      <span>{used} / {plan.trackers_per_movie} trackers</span>
                    </li>;
                  })}
                </ul>}
                <p className="mt-1 text-xs text-white/55">{plan.cancelled_at ? 'Cancelled' : active ? 'Expires' : 'Expired'} {date(plan.cancelled_at || plan.expires_at)} IST</p>
                {active && planResult.canCancel && <button type="button" className="mt-3 text-xs font-semibold text-red-300 hover:text-red-200 disabled:opacity-50"
                  disabled={cancelling !== null} onClick={() => cancelPlan(plan.id)}>
                  {cancelling === plan.id ? 'Cancelling...' : 'Cancel plan'}
                </button>}
              </div>;
            })}
            <Link to="/" className="btn-outline">Browse movies <ArrowRight size={16} /></Link>
          </div>
        </section>}
      </div>

      {account && <CampaignPreferences key={account.id} account={account} />}
      {account === null && hash === '#email-preferences' && <section id="email-preferences" className="glass-panel mt-6 space-y-3 p-5">
        <h2 className="font-bold">Offer and announcement emails</h2>
        <Link to={'/login?from=' + encodeURIComponent('/subscription#email-preferences')} className="btn-outline">
          Sign in to manage email preferences <ArrowRight size={16} />
        </Link>
      </section>}
      {checkoutOpen && <dialog ref={checkoutDialog} aria-labelledby="plan-checkout-heading"
        onCancel={(event) => { event.preventDefault(); closeCheckout(); }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-[#17171c] p-0 text-white shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm">
        <header className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6">
          <h2 id="plan-checkout-heading" className="flex items-center gap-2 text-lg font-bold"><CreditCard size={19} className="text-accent-400" /> Plan checkout</h2>
          <button type="button" aria-label="Close plan checkout" disabled={saving} onClick={closeCheckout}
            className="rounded-lg border border-white/10 p-2 text-white/75 hover:bg-white/10 focus-visible:outline focus-visible:outline-accent-400 disabled:opacity-40">
            <X size={18} />
          </button>
        </header>
        <div className="p-5 sm:p-6">
        {legacyCheckout ? <div className="space-y-3">
          <p className="text-sm text-white/65">Direct plan checkout is temporarily unavailable. You can still browse movies and set alerts.</p>
          <Link to="/#tracker" className="btn-outline px-4 py-2.5 text-sm">Choose a movie <ArrowRight size={16} /></Link>
        </div> : offer?.accountId === accountId && offer?.mode === 'plan_slot' ? <p className="text-sm text-white/65">
          Your current plan has {offer.plan.total - offer.plan.used} tracker slots available.
        </p> : <form onSubmit={pay} className="space-y-4">
          <div aria-live="polite" className="rounded-xl border border-white/10 bg-white/5 p-4">
            <p className="text-2xl font-bold">{ready ? amount(offer.amount_paise) : quoteError ? 'Total unavailable' : 'Checking price…'}</p>
            {ready && <p className="mt-1 text-sm text-white/65">{offer.plan_trackers} movies · {offer.trackers_per_movie || 3} trackers per movie · {offer.plan_days} days</p>}
            <p className="mt-1 text-xs text-white/55">Secure one-time payment.</p>
            {ready && offer.discount_paise > 0 && <p className="mt-1 text-xs text-emerald-300">{amount(offer.discount_paise)} discount applied</p>}
          </div>
          <label className="block text-sm">Offer code (optional)
            <input className="glass-input mt-1" value={coupon} maxLength={32} autoComplete="off" onChange={(event) => setCoupon(event.target.value)} />
          </label>
          {(!ready || offer.amount_paise > 0) && <label className="block text-sm">Mobile number
            <input className="glass-input mt-1" value={phone} type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[0-9]{10}" required
              onChange={(event) => setPhone(event.target.value)} />
          </label>}
          {quoteError && <p role="alert" className="text-sm text-amber-300">{quoteError}
            <button type="button" className="ml-2 underline" onClick={() => setRefresh((previous) => previous + 1)}>Retry</button>
          </p>}
          {paymentError && <p role="alert" className="text-sm text-amber-300">{paymentError}</p>}
          <button type="submit" className="btn-primary w-full" disabled={!ready || saving}>
            {saving ? 'Opening checkout...' : ready ? (offer.amount_paise === 0 ? 'Activate free package' : 'Pay ' + amount(offer.amount_paise)) : 'Continue to payment'}
          </button>
        </form>}
        </div>
      </dialog>}
    </div>
  );
}
