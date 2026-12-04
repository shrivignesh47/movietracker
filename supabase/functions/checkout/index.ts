import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { payuKey, payuMode, payuReady, payuSalt, sha512, siteOrigin } from "../_shared/payu.ts";
import { createRazorpayOrder, razorpayKeyId, razorpayMode, razorpayReady } from "../_shared/razorpay.ts";
import { bookingEmailConfig } from "../_shared/booking-email.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });
const movieKey = (title: string) => title.toLowerCase().replace(/[^a-z0-9]/g, "");
const safeField = (value: string) => value.replace(/[|\r\n]/g, " ");

function readAlert(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const fields = ["movie_title", "source", "city_code", "city_name", "source_movie_id",
    "slug", "alt_source_movie_id", "alt_slug", "theater_name", "language", "target_date", "screening_format"];
  const alert: Record<string, string | null> = {};
  for (const field of fields) {
    const value = raw[field];
    if (value != null && (typeof value !== "string" || value.length > 256)) return null;
    alert[field] = value?.trim() || null;
  }
  if (!alert.movie_title || !alert.city_code ||
      !["district", "bookmyshow"].includes(alert.source || "") ||
      (alert.screening_format && !["2D", "3D"].includes(alert.screening_format))) return null;
  if (raw.email_notifications != null && typeof raw.email_notifications !== "boolean") return null;
  return { ...alert, movie_title: alert.movie_title, screening_format: alert.screening_format,
    email_notifications: raw.email_notifications === true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(req.headers.get("Authorization")?.replace(/^Bearer /i, ""));
    if (!user?.email) return json({ error: "Sign in required" }, 401);

    const body = await req.json().catch(() => null);
    const action = body?.action === "create-order" ? "pay" : body?.action;
    if (!["quote", "pay", "use_slot"].includes(action)) return json({ error: "Invalid action" }, 400);
    const subscription = body.subscription === true && action !== "use_slot";
    const alert = subscription ? null : readAlert(body.alert);
    const emailAlertsAvailable = Boolean(bookingEmailConfig() && user.email_confirmed_at);
    if (alert?.email_notifications && !emailAlertsAvailable) {
      return json({ error: "Booking email is unavailable for this account." }, 409);
    }
    const title = subscription ? "" : action === "quote" ? String(body.movie_title || "").trim() : alert?.movie_title;
    if (!subscription && (!title || title.length > 256)) {
      return json({ error: "Valid movie and alert details required" }, 400);
    }
    const formatSupport = !subscription && (action === "quote" || alert?.screening_format)
      ? !((await admin.from("alerts").select("screening_format").limit(0)).error)
      : false;
    if (alert?.screening_format && !formatSupport) {
      return json({ error: "Format-specific alerts are temporarily unavailable." }, 503);
    }

    if (action !== "quote" && !subscription) {
      const { data, error } = await admin.from("telegram_links").select("telegram_chat_id")
        .eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!data?.telegram_chat_id) return json({ error: "Connect Telegram before setting your alert" }, 409);
    }

    if (action === "use_slot") {
      const { data, error } = await admin.rpc("consume_plan_alert", { p_user: user.id, p_alert: alert });
      if (error) throw error;
      if (!data) return json({ error: "No tracker slots are available. Reopen this alert to get a new price." }, 409);
      return json({ ok: true, alert_id: data });
    }

    const key = title ? movieKey(title) : null;
    const [plans, price, settings] = await Promise.all([
      admin.from("plans").select("trackers_used, trackers_total, expires_at")
        .eq("user_id", user.id).gt("expires_at", new Date().toISOString()).order("expires_at"),
      key ? admin.from("movie_pricing").select("movie_title, price_paise")
        .eq("movie_key", key).eq("is_active", true).maybeSingle() : { data: null, error: null },
      admin.from("settings").select("key, value").in("key", ["plan_price_paise", "plan_trackers", "plan_days", "plan_visible"]),
    ]);
    if (plans.error || price.error || settings.error) throw plans.error || price.error || settings.error;
    const plan = plans.data.find((p) => p.trackers_used < p.trackers_total);
    if (plan) {
      if (action === "pay") return json({ error: "Your current plan has tracker slots available. Use them before buying another plan." }, 409);
      return json({ mode: "plan_slot", email_alerts_available: emailAlertsAvailable, screening_format_supported: formatSupport, plan: { used: plan.trackers_used, total: plan.trackers_total, expires_at: plan.expires_at } });
    }

    const config = Object.fromEntries(settings.data.map(({ key, value }) => [key, Number(value)]));
    const planPrice = config.plan_price_paise ?? 9900;
    const trackers = config.plan_trackers ?? 3;
    const days = config.plan_days ?? 30;
    if (![planPrice, trackers, days].every(Number.isSafeInteger) ||
        planPrice < 100 || planPrice > 10000000 || trackers < 1 || trackers > 100 || days < 1 || days > 365) {
      throw new Error("Invalid plan settings");
    }

    const product = price.data ? "alert" : "plan";
    if (product === "plan" && settings.data.some(({ key, value }) => key === "plan_visible" && value === false)) {
      return json({ error: "New subscription purchases are currently unavailable." }, 409);
    }
    const amount = price.data?.price_paise ?? planPrice;
    const code = String(body.coupon_code || "").trim().toUpperCase();
    let discount = 0;
    let couponId = null;
    if (code) {
      const { data: coupon, error } = await admin.from("coupons").select("*").eq("code", code)
        .eq("is_active", true).maybeSingle();
      if (error) throw error;
      if (!coupon || Date.parse(coupon.valid_from) > Date.now() ||
          (coupon.valid_until && Date.parse(coupon.valid_until) <= Date.now()) ||
          (coupon.movie_key && (product !== "alert" || coupon.movie_key !== key))) {
        return json({ error: "This coupon is unavailable for this purchase." }, 409);
      }
      discount = Math.min(amount - 100, coupon.discount_type === "percent"
        ? Math.floor(amount * coupon.value / 100)
        : coupon.value);
      couponId = coupon.id;
    }

    const finalAmount = amount - discount;
    if (action === "quote") {
      return json({
        mode: price.data ? "pay_per_alert" : "plan_required",
        screening_format_supported: formatSupport,
        email_alerts_available: emailAlertsAvailable,
        movie_title: price.data?.movie_title,
        amount_paise: finalAmount, discount_paise: discount,
        plan_price_paise: finalAmount, plan_trackers: trackers, plan_days: days,
      });
    }

    const hasPlanTerms = subscription || body.expected_plan_trackers != null || body.expected_plan_days != null;
    const changedPlan = product === "plan" && hasPlanTerms &&
      (body.expected_plan_trackers !== trackers || body.expected_plan_days !== days);
    if (body.product_type !== product || body.expected_amount_paise !== finalAmount || changedPlan) {
      return json({ error: "The checkout price or plan changed. Review the updated offer before paying." }, 409);
    }
    const phone = String(body.phone || "").trim();
    if (!/^\d{10}$/.test(phone)) return json({ error: "Enter a 10-digit mobile number." }, 400);
    if (!Number.isSafeInteger(finalAmount) || finalAmount < 100) return json({ error: "Order amount must be at least ₹1." }, 400);
    const useRazorpay = razorpayReady && body.gateway === "razorpay" &&
      (razorpayMode === "live" || !Deno.env.get("SB_REGION"));
    if (body.gateway === "razorpay" && !useRazorpay) return json({ error: "Secure checkout is currently unavailable." }, 503);
    if (!useRazorpay && !payuReady()) return json({ error: "Secure checkout is currently unavailable." }, 503);

    const txnid = (useRazorpay ? "RZ" : "MT") + crypto.randomUUID().replaceAll("-", "").slice(0, 22).toUpperCase();
    const order = useRazorpay ? await createRazorpayOrder(finalAmount, txnid) : null;
    if (useRazorpay && (!/^order_[a-zA-Z0-9]+$/.test(order?.id) || order.amount !== finalAmount ||
        order.currency !== "INR" || order.receipt !== txnid)) throw new Error("Razorpay order could not be validated");
    const { data: payment, error } = await admin.from("payments").insert({
      user_id: user.id, txnid, amount_paise: finalAmount, discount_paise: discount,
      product_type: product, movie_key: key, coupon_id: couponId, alert_payload: alert ?? {},
      plan_trackers: product === "plan" ? trackers : null, plan_days: product === "plan" ? days : null,
      payu_mode: useRazorpay ? razorpayMode : payuMode,
      ...(order ? { gateway: "razorpay", razorpay_order_id: order.id } : {}),
    }).select("id").single();
    if (error) throw error;
    if (order) return json({ gateway: "razorpay", order_id: order.id, amount: order.amount, currency: order.currency, key_id: razorpayKeyId });

    const { data: profile } = await admin.from("profiles").select("name").eq("id", user.id).maybeSingle();
    const firstname = safeField(profile?.name || "Movie Fan").slice(0, 40);
    const email = user.email;
    const amountText = (finalAmount / 100).toFixed(2);
    const productinfo = price.data ? safeField(`MovieTracker alert: ${price.data.movie_title}`)
      : `MovieTracker Plan - ${trackers} trackers / ${days} days`;
    const udf1 = String(payment.id);
    const udf2 = siteOrigin();
    const fields = [payuKey, txnid, amountText, productinfo, firstname, email,
      udf1, udf2, "", "", "", "", "", "", "", "", payuSalt];
    const hash = await sha512(fields.join("|"));
    const returnUrl = `${supabaseUrl}/functions/v1/payu-return`;
    return json({
      action: `https://${payuMode === "live" ? "secure" : "test"}.payu.in/_payment`,
      fields: { key: payuKey, txnid, amount: amountText, productinfo, firstname,
        email, phone, surl: returnUrl, furl: returnUrl, udf1, udf2, hash },
    });
  } catch (error) {
    console.error("Checkout failed", error);
    return json({ error: "Could not complete checkout. Try again shortly." }, 500);
  }
});
