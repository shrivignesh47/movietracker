type EmailJob = { id: string; recipient: string; message: string; attempts: number };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function drainBookingEmails(
  db: any, config: { token: string; endpoint: string }, stopAt: number, scanning: () => boolean,
  send: typeof fetch = fetch,
) {
  let accepted = 0;
  let attempted = 0;
  while (attempted < 25 && Date.now() + 12000 < stopAt) {
    const started = Date.now();
    const { data, error } = await db.rpc("scanner_claim_booking_email");
    if (error) throw error;
    const job: EmailJob | undefined = data?.[0];
    if (!job) {
      if (!scanning()) break;
      await wait(900);
      continue;
    }
    attempted++;
    let outcome = "uncertain";
    let messageId: string | null = null;
    try {
      const response = await send(config.endpoint, {
        method: "POST",
        redirect: "error",
        headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: job.id, recipient: job.recipient, message: job.message }),
        signal: AbortSignal.timeout(11000),
      });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.outcome === "accepted" && typeof result.message_id === "string") {
        outcome = "accepted";
        messageId = result.message_id;
      } else if (response.status === 503 && ["retry", "unavailable"].includes(result?.outcome)) {
        outcome = result.outcome;
      } else if ([400, 401, 422].includes(response.status) && ["invalid", "unauthorized", "rejected"].includes(result?.outcome)) {
        outcome = result.outcome === "unauthorized" ? "unavailable" : "failed";
      }
    } catch {
      // The SMTP server may already have accepted the email. Avoid a duplicate.
    }
    const retry = ["retry", "unavailable"].includes(outcome) && job.attempts < 6;
    const retrySeconds = Math.min(120, 5 * 2 ** Math.min(job.attempts, 5));
    const update = retry
      ? { smtp_started_at: null, available_at: new Date(Date.now() + retrySeconds * 1000).toISOString() }
      : { outcome: ["retry", "unavailable"].includes(outcome) ? "failed" : outcome,
        smtp_started_at: null, provider_id: messageId, recipient: null, message: null };
    const { error: saveError } = await db.from("booking_email_queue").update(update)
      .eq("id", job.id).eq("outcome", "pending").eq("attempts", job.attempts);
    if (saveError) throw saveError;
    if (outcome === "accepted") accepted++;
    if (outcome === "unavailable" || outcome === "retry") break;
    await wait(Math.max(0, started + 550 - Date.now()));
  }
  return accepted;
}
