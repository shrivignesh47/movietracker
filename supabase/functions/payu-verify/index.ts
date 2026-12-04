import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { reconcilePayment } from "../_shared/payu.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(req.headers.get("Authorization")?.replace(/^Bearer /i, ""));
    if (!user) return json({ error: "Sign in required" }, 401);
    const { txnid } = await req.json();
    if (typeof txnid !== "string" || !/^[A-Z0-9]{1,25}$/.test(txnid) || txnid.startsWith("RZ")) {
      return json({ error: "Invalid transaction ID" }, 400);
    }
    const lookup = () => admin.from("payments").select("*").eq("txnid", txnid).eq("user_id", user.id).maybeSingle();
    const { data: payment, error } = await lookup();
    if (error) throw error;
    if (!payment) return json({ error: "Payment not found" }, 404);

    const status = await reconcilePayment(admin, payment);
    if (status !== "success") return json({ status, unconfirmed: status === "pending" });

    const { data: settled, error: readError } = await lookup();
    if (readError || !settled) throw readError || new Error("Payment unavailable");
    const activated = settled.product_type === "plan"
      ? (await admin.from("plans").select("trackers_total, expires_at").eq("payment_id", settled.id).maybeSingle()).data
      : (await admin.from("alerts").select("movie_title").eq("id", settled.alert_id).maybeSingle()).data;
    return json({
      status, activated,
      payment: {
        product_type: settled.product_type, amount_paise: settled.amount_paise,
        alert_payload: { movie_title: settled.alert_payload?.movie_title },
      },
    });
  } catch (error) {
    console.error("PayU verification failed", error);
    return json({ error: "Could not verify payment" }, 500);
  }
});
