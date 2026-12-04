import { useState } from 'react';
import { CreditCard } from 'lucide-react';
import { payments } from '../api';
import submitPayment from '../submitPayment';

export default function AdminRazorpayTest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paymentId, setPaymentId] = useState('');

  async function openTest() {
    setBusy(true);
    setError('');
    setPaymentId('');
    try {
      const { data, error: orderError } = await payments.createRazorpayTest();
      if (orderError || !data?.key_id?.startsWith('rzp_test_')) {
        throw new Error(orderError?.error || 'Razorpay Test Mode is unavailable.');
      }
      const result = await submitPayment(data, '', setError, payments.verifyRazorpayTest);
      setError('');
      setPaymentId(result.payment_id);
    } catch (failure) {
      setError(failure.message || 'Could not complete the test payment.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="glass-panel space-y-3 p-4">
    <h3 className="font-semibold">Razorpay setup test</h3>
    <p className="text-sm text-white/65">Simulate a ₹1 payment using the test credentials shown in the Razorpay dashboard.</p>
    <button type="button" className="btn-outline px-4 py-2 text-sm" onClick={openTest} disabled={busy}>
      <CreditCard size={16} /> {busy ? 'Checkout open…' : 'Open ₹1 test checkout'}
    </button>
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    {paymentId && <p role="status" className="text-sm text-emerald-300">Test payment captured. Reference {paymentId}.</p>}
  </div>;
}
