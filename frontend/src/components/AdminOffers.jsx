import { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { supabase } from '../api';

const movieKey = (title) => title.toLowerCase().replace(/[^a-z0-9]/g, '');
const money = (paise) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

export default function AdminOffers() {
  const [prices, setPrices] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState('percent');
  const [busy, setBusy] = useState(false);
  const [editingPrice, setEditingPrice] = useState(null);

  async function load() {
    const [movieRows, couponRows] = await Promise.all([
      supabase.from('movie_pricing').select('*').is('archived_at', null).order('movie_title'),
      supabase.from('coupons').select('*').is('archived_at', null).order('id', { ascending: false }),
    ]);
    if (movieRows.error || couponRows.error) throw movieRows.error || couponRows.error;
    setPrices(movieRows.data);
    setCoupons(couponRows.data);
  }

  useEffect(() => { load().catch((error) => toast.error(error.message)); }, []);

  async function save(operation, success) {
    setBusy(true);
    try {
      const { error } = await operation;
      if (error) throw error;
      await load();
      toast.success(success);
      return true;
    } catch (error) {
      toast.error(error.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function savePrice(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const title = values.get('title').trim();
    const key = movieKey(title);
    if (!key) return toast.error('Enter a movie title with letters or numbers.');
    const price = Math.round(Number(values.get('price')) * 100);
    const reference = values.get('reference') ? Math.round(Number(values.get('reference')) * 100) : null;
    if (reference !== null && reference <= price) return toast.error('The original price must be higher than the offer price.');
    const valuesToSave = { movie_title: title, price_paise: price, reference_price_paise: reference, included_in_plans: values.has('included') };
    const operation = editingPrice
      ? supabase.from('movie_pricing').update(valuesToSave).eq('movie_key', editingPrice.movie_key).is('archived_at', null)
      : supabase.from('movie_pricing').upsert({ ...valuesToSave, movie_key: key, is_active: true, archived_at: null });
    if (await save(operation.select('movie_key').single(), 'Movie price saved')) {
      setEditingPrice(null);
      form.reset();
    }
  }

  async function saveCoupon(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const amount = Number(values.get('value'));
    if (await save(supabase.from('coupons').insert({
      code, discount_type: discountType,
      value: discountType === 'percent' ? amount : Math.round(amount * 100),
      movie_key: values.get('movie') || null,
      applies_to: values.get('scope'),
      valid_until: values.get('expires')
        ? new Date(values.get('expires') + 'T23:59:59.999+05:30').toISOString() : null,
    }), 'Coupon created')) {
      form.reset();
      setCode('');
    }
  }

  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <section className="glass-panel p-6 rounded-3xl space-y-4">
        <h2 className="font-display font-bold text-xl">Movie prices</h2>
        <form key={editingPrice?.movie_key || 'new-price'} className="space-y-3" onSubmit={savePrice}>
          <label className="block text-sm">Movie title
            <input className="glass-input mt-1" name="title" defaultValue={editingPrice?.movie_title}
              readOnly={Boolean(editingPrice)} required maxLength={160} />
          </label>
          <label className="block text-sm">Checkout price in rupees
            <input className="glass-input mt-1" name="price" type="number" min="1" max="100000" step="0.01"
              defaultValue={editingPrice ? editingPrice.price_paise / 100 : ''} required />
          </label>
          <label className="block text-sm">Original price in rupees (optional)
            <input className="glass-input mt-1" name="reference" type="number" min="1" max="100000" step="0.01"
              defaultValue={editingPrice?.reference_price_paise ? editingPrice.reference_price_paise / 100 : ''} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input name="included" type="checkbox" defaultChecked={editingPrice?.included_in_plans !== false} /> Include this paid movie in packages
          </label>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="btn-primary">{editingPrice ? 'Update movie price' : 'Save movie price'}</button>
            {editingPrice && <button type="button" disabled={busy} className="btn-outline" onClick={() => setEditingPrice(null)}>Cancel edit</button>}
          </div>
        </form>
        <ul className="divide-y divide-white/10">
          {prices.map((price) => (
            <li key={price.movie_key} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span>{price.movie_title} · {price.reference_price_paise && <del className="mr-1 text-white/55">{money(price.reference_price_paise)}</del>}{money(price.price_paise)}</span>
              <div className="flex flex-wrap gap-2">
              <button disabled={busy} className="btn-outline" onClick={() => setEditingPrice(price)}>Edit</button>
              <button disabled={busy} className="btn-outline" onClick={() => save(
                supabase.from('movie_pricing').update({ is_active: !price.is_active }).eq('movie_key', price.movie_key),
                price.is_active ? 'Movie price disabled' : 'Movie price enabled',
              )}>{price.is_active ? 'Disable' : 'Enable'}</button>
              <button disabled={busy} className="btn-outline text-red-300" onClick={async () => {
                if (!window.confirm(`Delete the one-time offer for ${price.movie_title}? New alerts will use the plan when available.`)) return;
                if (await save(supabase.rpc('archive_offer', { p_kind: 'movie', p_key: price.movie_key }), 'Movie price deleted')) {
                  setEditingPrice((current) => current?.movie_key === price.movie_key ? null : current);
                }
              }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="glass-panel p-6 rounded-3xl space-y-4">
        <h2 className="font-display font-bold text-xl">Offer coupons</h2>
        <form className="space-y-3" onSubmit={saveCoupon}>
          <label className="block text-sm">Coupon code
            <input className="glass-input mt-1" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())}
              pattern="[A-Z0-9\-]{3,32}" required maxLength={32} />
          </label>
          <button type="button" className="btn-outline" onClick={() =>
            setCode('MT-' + crypto.randomUUID().slice(0, 8).toUpperCase())}>Generate code</button>
          <label className="block text-sm">Discount type
            <select className="glass-input mt-1" value={discountType} onChange={(event) => setDiscountType(event.target.value)}>
              <option value="percent">Percentage</option>
              <option value="fixed">Fixed amount in rupees</option>
            </select>
          </label>
          <label className="block text-sm">Discount value
            <input className="glass-input mt-1" name="value" type="number" min={discountType === 'percent' ? '1' : '0.01'}
              max={discountType === 'percent' ? '100' : '100000'} step={discountType === 'percent' ? '1' : '0.01'} required />
          </label>
          <label className="block text-sm">Eligible purchase
            <select className="glass-input mt-1" name="movie">
              <option value="">Any paid alert or plan</option>
              {prices.map((price) => <option key={price.movie_key} value={price.movie_key}>{price.movie_title}</option>)}
            </select>
          </label>
          <label className="block text-sm">Expires at end of day IST (optional)
            <input className="glass-input mt-1" name="expires" type="date" />
          </label>
          <label className="block text-sm">Applies to
            <select name="scope" className="glass-input mt-1">
              <option value="all">All offers</option><option value="alert">Paid alerts</option>
              <option value="plan">Packages</option><option value="booster">Boosters</option>
              <option value="extra_movie">Extra movies</option>
            </select>
          </label>
          <button disabled={busy} className="btn-primary">Create coupon</button>
        </form>
        <ul className="divide-y divide-white/10">
          {coupons.map((coupon) => (
            <li key={coupon.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span>{coupon.code} · {coupon.discount_type === 'percent' ? coupon.value + '%' : money(coupon.value)} · {coupon.used_count} used</span>
              <div className="flex flex-wrap gap-2">
              <button disabled={busy} className="btn-outline" onClick={() => save(
                supabase.from('coupons').update({ is_active: !coupon.is_active }).eq('id', coupon.id),
                coupon.is_active ? 'Coupon disabled' : 'Coupon enabled',
              )}>{coupon.is_active ? 'Disable' : 'Enable'}</button>
              <button disabled={busy} className="btn-outline text-red-300" onClick={() => {
                if (window.confirm(`Delete coupon ${coupon.code}? Customers can no longer apply it.`)) {
                  save(supabase.rpc('archive_offer', { p_kind: 'coupon', p_key: String(coupon.id) }), 'Coupon deleted');
                }
              }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
