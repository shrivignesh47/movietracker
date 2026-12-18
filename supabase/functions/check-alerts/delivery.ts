type DeliveryJob = { id: string; chat_id: number; message: string; attempts: number; skip_reason: string | null };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function drainTelegramQueue(
  admin: any, botToken: string | undefined, stopAt: number, scanning: () => boolean,
) {
  let notified = 0;
  let throttled = 0;
  const { error: recoveryError } = await admin.rpc("scanner_recover_deliveries");
  if (recoveryError) throw recoveryError;
  if (!botToken) return { notified, throttled };

  while (Date.now() + 8500 < stopAt) {
    const started = Date.now();
    const { data, error } = await admin.rpc("scanner_claim_deliveries", { p_limit: 15 });
    if (error) throw error;
    const jobs: DeliveryJob[] = data ?? [];
    if (!jobs.length && !scanning()) break;

    const outcomes = await Promise.all(jobs.map(async (job) => {
      let outcome = job.skip_reason ?? "uncertain";
      let messageId = null;
      let sentAt = null;
      let errorCode = null;
      let retryAfter = null;
      if (!job.skip_reason) {
        try {
          const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: job.chat_id, text: job.message, disable_web_page_preview: false,
              reply_markup: { inline_keyboard: [[{ text: "Confirm received", callback_data: `receipt:${job.id}` }]] },
            }),
            signal: AbortSignal.timeout(8000),
          });
          const sent = await response.json().catch(() => null);
          const message = sent?.result;
          if (sent?.ok === true && Number(message?.chat?.id) === Number(job.chat_id) &&
              Number.isSafeInteger(message?.message_id) && message.message_id > 0 &&
              Number.isSafeInteger(message?.date) && message.date > 0) {
            outcome = "sent";
            messageId = message.message_id;
            sentAt = new Date(message.date * 1000).toISOString();
          } else if (response.status === 429 || sent?.error_code === 429) {
            outcome = "failed";
            errorCode = 429;
            const delay = Number(sent?.parameters?.retry_after);
            if (job.attempts < 5) retryAfter = Number.isSafeInteger(delay) && delay > 0 ? delay : 2;
          } else if (sent?.ok === false && Number.isInteger(sent.error_code) && sent.error_code < 500) {
            outcome = "failed";
            errorCode = sent.error_code;
          }
        } catch {
          // An interrupted request can have reached Telegram.
        }
      }
      const result = {
        p_id: job.id, p_outcome: outcome, p_message_id: messageId,
        p_sent_at: sentAt, p_error_code: errorCode, p_retry_after: retryAfter,
      };
      let { error: saveError } = await admin.rpc("scanner_complete_delivery", result);
      if (saveError && outcome === "sent" && Date.now() + 300 < stopAt) {
        await sleep(200);
        ({ error: saveError } = await admin.rpc("scanner_complete_delivery", result));
      }
      if (saveError) console.error("Could not record Telegram delivery", job.id, saveError.code);
      return { sent: !saveError && outcome === "sent", throttled: errorCode === 429 };
    }));
    notified += outcomes.filter((result) => result.sent).length;
    throttled += outcomes.filter((result) => result.throttled).length;
    if (outcomes.some((result) => result.throttled)) break;
    await sleep(Math.max(0, started + 1100 - Date.now()));
  }
  return { notified, throttled };
}
