export function bookingEmailConfig() {
  const token = Deno.env.get("BOOKING_SMTP_TOKEN")?.trim();
  const endpoint = Deno.env.get("BOOKING_SMTP_URL")?.trim();
  if (!token || !endpoint) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol === "https:" && !url.username && !url.password) return { token, endpoint };
  } catch {
    // The switch stays unavailable for a malformed relay URL.
  }
  return null;
}
