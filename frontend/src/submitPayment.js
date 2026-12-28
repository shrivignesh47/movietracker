import { payments } from './api';
import submitToPayu from './submitToPayu';

let checkoutScript;

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!checkoutScript) {
    checkoutScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Payment checkout did not load.'));
      script.onerror = () => reject(new Error('Could not load payment checkout. Try again.'));
      document.head.appendChild(script);
    }).catch((error) => {
      checkoutScript = undefined;
      throw error;
    });
  }
  return checkoutScript;
}

// check-alerts settles captured orders the browser could not confirm.
const recoveryNote = (proof) => ' If money was deducted, your purchase activates automatically within a few minutes. '
  + 'Do not pay again. Payment reference: ' + proof.razorpay_payment_id;

async function confirmPayment(response, verify) {
  const proof = {
    razorpay_payment_id: response.razorpay_payment_id,
    razorpay_order_id: response.razorpay_order_id,
    razorpay_signature: response.razorpay_signature,
  };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await verify(proof);
    if (data?.ok) return data;
    if (!error?.pending) throw new Error((error?.error || 'Payment could not be verified.') + recoveryNote(proof));
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error('Your payment is awaiting capture.' + recoveryNote(proof));
}

export default async function submitPayment(order, phone, onFailure, verify = payments.verifyRazorpay) {
  if (order.free_checkout && order.ok) return order;
  if (order.gateway !== 'razorpay') {
    submitToPayu(order.action, order.fields);
    return null;
  }

  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    let verifying = false;
    const checkout = new Razorpay({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount,
      currency: order.currency,
      name: 'MovieTracker',
      image: window.location.origin + '/movietracker-logo.png',
      ...(phone ? { prefill: { contact: '+91' + phone } } : {}),
      theme: { color: '#d83164' },
      handler: (response) => {
        verifying = true;
        confirmPayment(response, verify).then(resolve, reject);
      },
      modal: { ondismiss: () => { if (!verifying) reject(new Error('Payment cancelled.')); } },
    });
    checkout.on('payment.failed', (event) => {
      onFailure(event?.error?.description || 'Payment failed. Try another payment method.');
    });
    checkout.open();
  });
}
