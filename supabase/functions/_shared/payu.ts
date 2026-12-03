export const payuMode = Deno.env.get("PAYU_MODE") || "test";
export const payuKey = Deno.env.get("PAYU_KEY") || "";
export const payuSalt = Deno.env.get("PAYU_SALT") || "";
export const siteOrigin = () => new URL(Deno.env.get("SITE_URL") || "http://localhost:5173").origin;
export const payuReady = () => ["live", "test"].includes(payuMode) && !!payuKey && !!payuSalt
  && (payuMode !== "live" || siteOrigin().startsWith("https://"));

export async function sha512(input: string) {
  const digest = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyPayu(txnid: string) {
  if (!payuReady()) return null;
  const command = "verify_payment";
  const hash = await sha512(`${payuKey}|${command}|${txnid}|${payuSalt}`);
  const url = payuMode === "live"
    ? "https://info.payu.in/merchant/postservice.php?form=2"
    : "https://test.payu.in/merchant/postservice?form=2";
  try {
    const response = await fetch(url, {
      method: "POST",
      body: new URLSearchParams({ key: payuKey, command, var1: txnid, hash }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const result = await response.json();
    return result.transaction_details?.[txnid] || null;
  } catch {
    return null;
  }
}

export async function reconcilePayment(admin: any, payment: any) {
  if (payment.status === "success") return "success";
  if (payment.payu_mode !== payuMode) return "pending";
  const details = await verifyPayu(payment.txnid);
  if (details?.txnid !== payment.txnid) return "pending";
  const status = String(details.status || "").toLowerCase();
  if (status === "success" && details.unmappedstatus === "captured" && details.mihpayid) {
    const amount = String(details.transaction_amount ?? details.amt ?? "");
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) return "pending";
    const { error } = await admin.rpc("settle_payment", {
      p_txnid: payment.txnid, p_gateway_id: String(details.mihpayid),
      p_amount: Math.round(Number(amount) * 100), p_mode: payuMode,
    });
    if (error) throw error;
    return "success";
  }
  if (["failure", "failed", "expired"].includes(status)) {
    const { data, error } = await admin.from("payments").update({
      status: status === "expired" ? "expired" : "failure",
      updated_at: new Date().toISOString(),
    }).eq("id", payment.id).neq("status", "success").select("status").maybeSingle();
    if (error) throw error;
    return data?.status || "success";
  }
  return "pending";
}
