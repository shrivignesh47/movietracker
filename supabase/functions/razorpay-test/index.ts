import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  createRazorpayOrder, fetchRazorpayOrder, fetchRazorpayPayment, razorpayKeyId,
  razorpayMode, verifyRazorpaySignature,
} from "../_shared/razorpay.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
const amount = 100;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json({ error: "Sign in required" }, 401);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Sign in required" }, 401);
    const { data: profile, error } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (profile?.role !== "superadmin") return json({ error: "Superadmin access required" }, 403);
    if (razorpayMode !== "test") return json({ error: "This tool requires Razorpay Test Mode credentials." }, 409);

    const body = await req.json().catch(() => null);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(user.id));
    const owner = Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const prefix = "MTTEST_" + owner + "_";
    if (body?.action === "create") {
      const receipt = prefix + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
      const order = await createRazorpayOrder(amount, receipt);
      if (!/^order_[a-zA-Z0-9]+$/.test(order?.id) || order.amount !== amount || order.currency !== "INR" ||
          order.receipt !== receipt) throw new Error("Unexpected test order");
      return json({ gateway: "razorpay", order_id: order.id, key_id: razorpayKeyId, amount, currency: "INR" });
    }
    if (body?.action !== "verify") return json({ error: "Invalid action" }, 400);
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body;
    if (typeof orderId !== "string" || !/^order_[a-zA-Z0-9]{1,64}$/.test(orderId) ||
        typeof paymentId !== "string" || !/^pay_[a-zA-Z0-9]{1,64}$/.test(paymentId) ||
        typeof signature !== "string" || !await verifyRazorpaySignature(orderId, paymentId, signature)) {
      return json({ error: "Invalid test payment signature" }, 400);
    }
    const [order, payment] = await Promise.all([fetchRazorpayOrder(orderId), fetchRazorpayPayment(paymentId)]);
    if (order.id !== orderId || typeof order.receipt !== "string" || !order.receipt.startsWith(prefix) ||
        order.amount !== amount || order.currency !== "INR" || payment.id !== paymentId ||
        payment.order_id !== orderId || payment.amount !== amount || payment.currency !== "INR") {
      return json({ error: "Payment does not match your test order" }, 400);
    }
    if (payment.status !== "captured") return json({ pending: true, error: "Test payment is awaiting capture" }, 409);
    return json({ ok: true, payment_id: paymentId });
  } catch {
    return json({ error: "Could not complete the Razorpay test. Check the Test Mode credentials and try again." }, 500);
  }
});
