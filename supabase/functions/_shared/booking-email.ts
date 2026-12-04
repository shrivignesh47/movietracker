export function bookingEmailConfig() {
  const key = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("BOOKING_EMAIL_FROM")?.trim();
  return key && from ? { key, from } : null;
}
