type EmailJob = { id: string; recipient: string; message: string; attempts: number };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function drainBookingEmails(
  db: any, config: { key: string; from: string }, stopAt: number, scanning: () => boolean,
  send: typeof fetch = fetch,
) {
  let accepted = 0;
  while (Date.now() + 6500 < stopAt) {
    const started = Date.now();
    const { data, error } = await db.rpc("scanner_claim_booking_email");
    if (error) throw error;
    const job: EmailJob | undefined = data?.[0];
    if (!job) {
      if (!scanning()) break;
      await wait(900);
      continue;
    }
    let status = 0;
    let providerId: string | null = null;
    let retrySeconds = Math.min(120, 5 * 2 ** Math.min(job.attempts, 5));
    try {
      const response = await send("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `movietracker-booking/${job.id}`,
        },
        body: JSON.stringify({ from: config.from, to: [job.recipient],
          subject: "MovieTracker booking alert", text: job.message }),
        signal: AbortSignal.timeout(6000),
      });
      status = response.status;
      const result = response.ok ? await response.json().catch(() => null) : null;
      if (typeof result?.id === "string" && result.id) providerId = result.id;
      const delay = Number(response.headers.get("Retry-After"));
      if (Number.isFinite(delay) && delay > 0) retrySeconds = Math.min(1800, Math.max(delay, retrySeconds));
    } catch {
      // Keep the same idempotency key on an ambiguous network failure.
    }
    const retryable = !status || status === 429 || status === 409 || status >= 500 || (status >= 200 && status < 300);
    const retry = !providerId && retryable && job.attempts < 6;
    const update = retry
      ? { available_at: new Date(Date.now() + retrySeconds * 1000).toISOString() }
      : { outcome: providerId ? "accepted" : "failed", provider_id: providerId, recipient: null, message: null };
    const { error: saveError } = await db.from("booking_email_queue").update(update)
      .eq("id", job.id).eq("outcome", "pending").eq("attempts", job.attempts);
    if (saveError) throw saveError;
    if (providerId) accepted++;
    if (status === 401 || status === 403 || status === 429) break;
    await wait(Math.max(0, started + 550 - Date.now()));
  }
  return accepted;
}
