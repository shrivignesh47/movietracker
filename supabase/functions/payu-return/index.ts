import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { payuKey, payuSalt, reconcilePayment, sha512, siteOrigin } from "../_shared/payu.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    const f = new URLSearchParams(await req.text());
    const txnid = f.get("txnid") || "";
    if (!/^[A-Z0-9]{1,25}$/.test(txnid) || txnid.startsWith("RZ") || !payuKey || !payuSalt || f.get("key") !== payuKey) {
      return new Response("Invalid callback", { status: 400 });
    }

    const fields = ["udf5", "udf4", "udf3", "udf2", "udf1", "email", "firstname", "productinfo", "amount", "txnid"];
    let parts = [payuSalt, f.get("status") || "", "", "", "", "", "",
      ...fields.map((key) => f.get(key) || ""), payuKey];
    const charges = f.get("additionalCharges") || f.get("additional_charges");
    if (charges) parts = [charges, ...parts];
    if (await sha512(parts.join("|")) !== f.get("hash")) {
      return new Response("Invalid callback signature", { status: 400 });
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await admin.from("payments").select("*").eq("txnid", txnid).maybeSingle();
    if (error) throw error;
    if (!data) return new Response("Unknown transaction", { status: 404 });
    const result = new URL("/payment/result", siteOrigin());
    result.searchParams.set("txnid", txnid);
    const webhook = new URL(req.url).searchParams.get("webhook") === "1";
    try {
      const status = await reconcilePayment(admin, data);
      if (webhook && status === "pending" && f.get("status") === "success") {
        return new Response("Retry reconciliation", { status: 503 });
      }
    } catch (error) {
      console.error("PayU callback reconciliation failed", error);
      if (webhook) {
        return new Response("Retry reconciliation", { status: 503 });
      }
    }
    if (new URL(req.url).searchParams.has("webhook")) return new Response("OK");
    return Response.redirect(result, 303);
  } catch (error) {
    console.error("PayU callback failed", error);
    return new Response("Could not reconcile payment", { status: 500 });
  }
});
