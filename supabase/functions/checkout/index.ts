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
const indiaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

function readAlert(raw: any) {
  if (!raw || typeof raw !== "object") return null;
  const fields = ["movie_title", "source", "city_code", "city_name", "source_movie_id",
    "slug", "alt_source_movie_id", "alt_slug", "theater_name", "language", "target_date", "screening_format",
    "time_window", "bms_language_event_code"];
  const alert: Record<string, string | null> = {};
  for (const field of fields) {
    const value = raw[field];
    if (value != null && (typeof value !== "string" || value.length > 256)) return null;
    alert[field] = value?.trim() || null;
  }
  if (!alert.movie_title || !alert.city_code ||
      !["district", "bookmyshow"].includes(alert.source || "") ||
      (alert.time_window && !["morning", "afternoon", "evening", "night"].includes(alert.time_window)) ||
      (alert.bms_language_event_code && (!alert.language || !/^ET\d+$/.test(alert.bms_language_event_code))) ||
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
    if (alert?.target_date && alert.target_date < indiaDate.format(new Date())) {
      return json({ error: "That show date has ended. Choose another date." }, 409);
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
    const [capacity, price, settings] = await Promise.all([
      key ? admin.rpc("tracker_plan_quote", { p_user: user.id, p_key: key }) : { data: null, error: null },
      key ? admin.from("movie_pricing").select("movie_title, price_paise, included_in_plans")
        .eq("movie_key", key).eq("is_active", true).maybeSingle() : { data: null, error: null },
      admin.from("settings").select("key, value").in("key", [
        "plan_price_paise", "plan_trackers", "plan_days", "plan_visible",
        "tracker_packages", "tracker_free_access", "tracker_booster_paise", "tracker_extra_movie_paise",
      ]),
    ]);
    if (capacity.error || price.error || settings.error) throw capacity.error || price.error || settings.error;
    const config = Object.fromEntries(settings.data.map(({ key, value }) => [key, value]));
    const features = { email_alerts_available: emailAlertsAvailable, screening_format_supported: formatSupport };
    if (!subscription && config.tracker_free_access === true) {
      return action === "quote" ? json({ ...features, mode: "free", amount_paise: 0 })
        : json({ error: "Tracking is free. Reopen the alert to continue." }, 409);
    }
    const eligible = price.data?.included_in_plans !== false;
    const plan = eligible ? capacity.data?.plan : null;
    if (!subscription && plan) {
      return action === "quote" ? json({ ...features, mode: "plan_slot", plan })
        : json({ error: "Your plan has a tracker slot. Reopen this alert to use it." }, 409);
    }
    if (subscription && config.tracker_free_access === true) {
      return json({ error: "Tracking is free for everyone at the moment." }, 409);
    }

    const defaultPackages = [
      { id: "standard", name: "3-movie package", movies: Number(config.plan_trackers ?? 3), price_paise: Number(config.plan_price_paise ?? 9900), days: Number(config.plan_days ?? 30), active: true },
      { id: "duo", name: "2-movie package", movies: 2, price_paise: 2200, days: 30, active: true },
    ];
    const packages = (Array.isArray(config.tracker_packages) ? config.tracker_packages : defaultPackages)
      .filter((p: any) => p && p.active === true && typeof p.id === "string" &&
        typeof p.name === "string" && p.name.length <= 90 &&
        Number.isSafeInteger(p.movies) && p.movies >= 1 && p.movies <= 100 &&
        Number.isSafeInteger(p.days) && p.days >= 1 && p.days <= 365 &&
        Number.isSafeInteger(p.price_paise) && p.price_paise >= 100 && p.price_paise <= 10000000 &&
        (!p.movie_titles || (typeof p.movie_titles === "string" && p.movie_titles.split(/\r?\n/)
          .every((value: string) => !value.trim() || Boolean(movieKey(value))))))
      .map((p: any) => ({
        ...p,
        movieKeys: typeof p.movie_titles === "string"
          ? [...new Set(p.movie_titles.split(/\r?\n/).map(movieKey).filter(Boolean))]
          : [],
      }));
    const booster = !subscription && eligible && capacity.data?.movie_limit_reached === true;
    const extraMovie = !subscription && eligible && capacity.data?.movie_package_exhausted === true;
    const product = !subscription && !booster && !extraMovie && price.data ? "alert" : "plan";
    const offerKind = booster ? "booster" : extraMovie ? "extra_movie" : product;
    const pkg = packages.find((p: any) =>
      (!body.package_id || p.id === body.package_id) && (!key || !p.movieKeys.length || p.movieKeys.includes(key)));
    if (offerKind === "plan" && (config.plan_visible === false || !pkg)) {
      return json({ error: "New package purchases are currently unavailable." }, 409);
    }
    const trackers = booster || extraMovie ? 1 : pkg?.movies;
    const days = booster || extraMovie ? 30 : pkg?.days;
    const amount = booster ? Number(config.tracker_booster_paise ?? 1000)
      : extraMovie ? Number(config.tracker_extra_movie_paise ?? 1000)
        : product === "alert" ? price.data.price_paise : pkg.price_paise;
    if (!Number.isSafeInteger(amount) || amount < 100 || amount > 10000000) throw new Error("Invalid price");
    const code = String(body.coupon_code || "").trim().toUpperCase();
    let discount = 0;
    let couponId = null;
    if (code) {
      const { data: coupon, error } = await admin.from("coupons").select("*").eq("code", code)
        .eq("is_active", true).maybeSingle();
      if (error) throw error;
      if (!coupon || Date.parse(coupon.valid_from) > Date.now() ||
          (coupon.valid_until && Date.parse(coupon.valid_until) <= Date.now()) ||
          (coupon.applies_to !== "all" && coupon.applies_to !== offerKind) ||
          (coupon.movie_key && (product !== "alert" || coupon.movie_key !== key))) {
        return json({ error: "This coupon is unavailable for this purchase." }, 409);
      }
      const requested = coupon.discount_type === "percent" ? Math.floor(amount * coupon.value / 100) : coupon.value;
      discount = requested >= amount ? amount : Math.min(amount - 100, requested);
      couponId = coupon.id;
    }

    const finalAmount = amount - discount;
    const offer = product === "plan" ? {
      kind: offerKind, name: booster ? "1-tracker booster" : extraMovie ? "Extra movie" : pkg.name,
      trackers_per_movie: booster ? 1 : 3,
      movie_keys: offerKind === "plan" ? pkg.movieKeys : [],
    } : null;
    if (action === "quote") {
      return json({
        ...features, mode: product === "alert" ? "pay_per_alert" : "plan_required",
        offer_kind: offerKind, offer_name: offer?.name, package_id: offerKind === "plan" ? pkg.id : null,
        movie_title: price.data?.movie_title,
        amount_paise: finalAmount, discount_paise: discount,
        plan_price_paise: finalAmount, plan_trackers: trackers, plan_days: days,
        trackers_per_movie: offer?.trackers_per_movie,
      });
    }
    const changedPlan = product === "plan" &&
      (body.expected_plan_trackers !== trackers || body.expected_plan_days !== days || body.expected_offer_kind !== offerKind);
    if (body.product_type !== product || body.expected_amount_paise !== finalAmount || changedPlan) {
      return json({ error: "The checkout price or plan changed. Review the updated offer before paying." }, 409);
    }
    const paymentFields = {
      user_id: user.id, amount_paise: finalAmount, discount_paise: discount,
      product_type: product, movie_key: key, coupon_id: couponId, alert_payload: alert ?? {},
      plan_trackers: product === "plan" ? trackers : null, plan_days: product === "plan" ? days : null,
      tracker_offer: offer,
    };
    if (finalAmount === 0) {
      const { data, error } = await admin.from("payments").insert({
        ...paymentFields, txnid: "FREE" + crypto.randomUUID().replaceAll("-", "").slice(0, 22),
        payu_mode: "live",
      }).select("id").single();
      if (error) throw error;
      const redeemed = await admin.rpc("redeem_free_tracker_payment", { p_user: user.id, p_id: data.id });
      if (redeemed.error?.code === "P0001") return json({ error: redeemed.error.message }, 409);
      if (redeemed.error) throw redeemed.error;
      return json({ ok: true, free_checkout: true, alert_id: redeemed.data });
    }
    const phone = String(body.phone || "").trim();
    if (!/^\d{10}$/.test(phone)) return json({ error: "Enter a 10-digit mobile number." }, 400);
    if (!Number.isSafeInteger(finalAmount) || finalAmount < 100) return json({ error: "Order amount must be at least ₹1." }, 400);
    const useRazorpay = razorpayReady && body.gateway === "razorpay" &&
      (razorpayMode === "live" || !Deno.env.get("SB_REGION"));
    if (body.gateway === "razorpay" && !useRazorpay) return json({ error: "Secure checkout is currently unavailable." }, 503);
    if (!useRazorpay && offer) return json({ error: "Secure package checkout is currently unavailable." }, 503);
    if (!useRazorpay && !payuReady()) return json({ error: "Secure checkout is currently unavailable." }, 503);

    const txnid = (useRazorpay ? "RZ" : "MT") + crypto.randomUUID().replaceAll("-", "").slice(0, 22).toUpperCase();
    const order = useRazorpay ? await createRazorpayOrder(finalAmount, txnid) : null;
    if (useRazorpay && (!/^order_[a-zA-Z0-9]+$/.test(order?.id) || order.amount !== finalAmount ||
        order.currency !== "INR" || order.receipt !== txnid)) throw new Error("Razorpay order could not be validated");
    const { data: payment, error } = await admin.from("payments").insert({
      ...paymentFields, txnid,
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
