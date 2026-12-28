export const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID")?.trim() ?? "";
const secret = Deno.env.get("RAZORPAY_KEY_SECRET")?.trim() ?? "";
export const razorpayMode = !razorpayKeyId || !secret ? "unconfigured"
  : /^rzp_live_[a-z0-9]+$/i.test(razorpayKeyId) ? "live"
  : /^rzp_test_[a-z0-9]+$/i.test(razorpayKeyId) ? "test" : "invalid_key_id";
export const razorpayReady = razorpayMode === "live" || razorpayMode === "test";

async function request(path: string, body?: { amount: number; currency: string; receipt: string }) {
  if (!razorpayReady) throw new Error("Razorpay is not configured");
  const response = await fetch("https://api.razorpay.com/v1" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Basic " + btoa(razorpayKeyId + ":" + secret), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Razorpay API HTTP " + response.status);
  return response.json();
}

export function createRazorpayOrder(amount: number, receipt: string) {
  if (!Number.isSafeInteger(amount) || amount < 100) throw new Error("Invalid order amount");
  return request("/orders", { amount, currency: "INR", receipt });
}

export function fetchRazorpayPayment(id: string) {
  return request("/payments/" + encodeURIComponent(id));
}

export function fetchRazorpayOrder(id: string) {
  return request("/orders/" + encodeURIComponent(id));
}

export function fetchRazorpayOrderPayments(id: string) {
  return request("/orders/" + encodeURIComponent(id) + "/payments");
}

export async function verifyRazorpaySignature(order: string, payment: string, signature: string) {
  if (!razorpayReady || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g)!, (byte) => parseInt(byte, 16));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(order + "|" + payment));
}
