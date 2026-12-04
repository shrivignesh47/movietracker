import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchRazorpayPayment, razorpayMode, razorpayReady, verifyRazorpaySignature } from "../_shared/razorpay.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") return json({ mode: razorpayMode });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json({ error: "Sign in required" }, 401);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Sign in required" }, 401);
    const { razorpay_order_id: order, razorpay_payment_id: payment, razorpay_signature: signature } =
      await req.json().catch(() => null) ?? {};
    if (typeof order !== "string" || !/^order_[a-zA-Z0-9]{1,64}$/.test(order) ||
        typeof payment !== "string" || !/^pay_[a-zA-Z0-9]{1,64}$/.test(payment) ||
        typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) {
      return json({ error: "Missing or invalid payment details" }, 400);
    }
    if (!razorpayReady) return json({ error: "Payment verification is unavailable" }, 503);
    const { data: record, error } = await admin.from("payments")
      .select("razorpay_order_id,razorpay_payment_id,amount_paise,payu_mode,status,alert_id")
      .eq("gateway", "razorpay").eq("razorpay_order_id", order).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!record) return json({ error: "Payment order not found" }, 404);
    if (!await verifyRazorpaySignature(record.razorpay_order_id, payment, signature)) {
      return json({ error: "Payment signature does not match" }, 400);
    }
    if (record.status === "success") return record.razorpay_payment_id === payment
      ? json({ ok: true, alert_id: record.alert_id }) : json({ error: "Payment does not match order" }, 400);
    if (record.payu_mode !== razorpayMode) return json({ error: "Payment mode does not match order" }, 400);
    const details = await fetchRazorpayPayment(payment);
    if (details.id !== payment || details.order_id !== record.razorpay_order_id ||
        details.amount !== record.amount_paise || details.currency !== "INR") {
      return json({ error: "Payment does not match order" }, 400);
    }
    if (details.status !== "captured") return json({ pending: true, error: "Payment capture is pending" }, 409);
    const result = await admin.rpc("settle_razorpay_payment", {
      p_user: user.id, p_order: record.razorpay_order_id, p_gateway_id: payment,
      p_amount: record.amount_paise, p_mode: razorpayMode,
    });
    if (result.error) throw result.error;
    return json({ ok: true, alert_id: result.data });
  } catch {
    return json({ error: "Could not verify payment. Contact support if payment was deducted." }, 500);
  }
});
