import { fetchRazorpayOrderPayments, razorpayMode, razorpayReady } from "../_shared/razorpay.ts";

// Activates Razorpay orders that were paid but never confirmed by the browser.
// settle_razorpay_payment locks the order and is safe to repeat, so this can
// run at the same time as verify-payment.
export async function recoverRazorpayPayments(db: any): Promise<number> {
  if (!razorpayReady) return 0;
  const { data: orders, error } = await db.rpc("claim_unsettled_razorpay", { p_mode: razorpayMode, p_limit: 10 });
  if (error) throw error;
  const settled = await Promise.all((orders ?? []).map(async (order: any) => {
    try {
      const payments = await fetchRazorpayOrderPayments(order.razorpay_order_id);
      const paid = (payments?.items ?? []).find((payment: any) =>
        payment.status === "captured" && payment.order_id === order.razorpay_order_id &&
        payment.amount === order.amount_paise && payment.currency === "INR" && !payment.amount_refunded);
      if (!paid) return 0;
      const result = await db.rpc("settle_razorpay_payment", {
        p_user: order.user_id, p_order: order.razorpay_order_id, p_gateway_id: paid.id,
        p_amount: order.amount_paise, p_mode: razorpayMode,
      });
      if (result.error) throw result.error;
      return 1;
    } catch (error: any) {
      console.error("Razorpay recovery failed", order.razorpay_order_id, error?.code ?? error?.message);
      return 0;
    }
  }));
  return settled.reduce((total: number, count: number) => total + count, 0);
}
