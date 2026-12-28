import assert from 'node:assert/strict';
import test from 'node:test';

const env = { RAZORPAY_KEY_ID: 'rzp_test_abc', RAZORPAY_KEY_SECRET: 'secret' };
globalThis.Deno = { env: { get: (key) => env[key] } };
const { recoverRazorpayPayments } = await import('../../supabase/functions/check-alerts/payments.ts');

const paid = { id: 'pay_1', order_id: 'order_1', amount: 2200, currency: 'INR', status: 'captured', amount_refunded: 0 };

async function recover(replies, settleError) {
  const settled = [];
  const orders = Object.keys(replies).map((id) => ({ user_id: 'alice', razorpay_order_id: id, amount_paise: 2200 }));
  globalThis.fetch = async (url) => {
    const reply = replies[url.split('/').at(-2)];
    return reply ? Response.json({ items: reply }) : new Response(null, { status: 500 });
  };
  const count = await recoverRazorpayPayments({
    rpc: async (name, args) => {
      if (name === 'claim_unsettled_razorpay') return { data: orders };
      settled.push(args);
      return { error: settleError };
    },
  });
  return { count, settled };
}

test('a captured payment is settled for the order owner and amount', async () => {
  const { count, settled } = await recover({ order_1: [{ ...paid, id: 'pay_0', status: 'failed' }, paid] });
  assert.equal(count, 1);
  assert.deepEqual(settled, [{ p_user: 'alice', p_order: 'order_1', p_gateway_id: 'pay_1', p_amount: 2200, p_mode: 'test' }]);
});

test('unpaid, refunded or mismatched payments are never settled', async () => {
  for (const change of [{ status: 'authorized' }, { status: 'refunded' }, { amount_refunded: 100 },
    { amount: 100 }, { currency: 'USD' }, { order_id: 'order_2' }]) {
    assert.deepEqual((await recover({ order_1: [{ ...paid, ...change }] })).settled, []);
  }
  assert.deepEqual((await recover({ order_1: [] })).settled, []);
});

test('one failing order does not block the others', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await recover({ order_9: null, order_1: [paid] })).count, 1);
  assert.equal((await recover({ order_1: [paid] }, { code: 'P0001' })).count, 0);
});
