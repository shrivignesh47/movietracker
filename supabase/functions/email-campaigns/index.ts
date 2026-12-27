import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { bookingEmailConfig } from "../_shared/booking-email.ts";
import { siteOrigin } from "../_shared/payu.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = request.headers.get("Authorization")?.replace(/^Bearer /i, "");
    if (!token) return json({ error: "Sign in required." }, 401);
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: "Sign in required." }, 401);
    const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profile?.role !== "superadmin") return json({ error: "Superadmin access required." }, 403);
    const input = await request.json().catch(() => ({}));
    if (input.action === "history") {
      const { data, error } = await db.from("email_campaigns").select("id,subject,segment,audience_size,created_at")
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      const relay = bookingEmailConfig();
      return json({ campaigns: data, smtp_ready: Boolean(relay),
        campaign_posters: relay ? await relaySupportsPosters(relay) : false, account_notices: true });
    }
    if (["preview", "queue", "start"].includes(input.action)) {
      if (!["all", "inactive", "checkout", "paid", "account_notice"].includes(input.segment) ||
          !Number.isSafeInteger(input.days) || input.days < 1 || input.days > 90) {
        return json({ error: "Choose an audience and a lookback from 1 to 90 days." }, 400);
      }
      if (input.action === "start" && !bookingEmailConfig()) {
        return json({ error: "Campaign email relay is not configured." }, 503);
      }
      if (input.action === "preview") {
        const { count, error } = await db.rpc("campaign_audience", { p_segment: input.segment, p_days: input.days },
          { head: true, count: "exact" });
        if (error) throw error;
        return json({ count });
      }
      const subject = typeof input.subject === "string" ? input.subject.trim() : "";
      const message = typeof input.message === "string" ? input.message.trim() : "";
      if (!subject || subject.length > 120 || /[\r\n]/.test(subject) || !message || message.length > 3600) {
        return json({ error: "Enter a subject and a message up to 3,600 characters." }, 400);
      }
      const posterUrl = input.poster_url;
      if (posterUrl != null && !validPoster(posterUrl)) {
        return json({ error: "Choose a valid HTTPS movie poster for the campaign." }, 400);
      }
      const { data, error } = await db.rpc("queue_email_campaign", {
        p_subject: subject, p_message: message, p_segment: input.segment, p_days: input.days,
        p_poster_url: posterUrl ?? null,
      });
      if (error) throw error;
      return json({ id: data });
    }
    if (!["status", "send"].includes(input.action) || typeof input.id !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(input.id)) return json({ error: "Invalid campaign request." }, 400);
    if (input.action === "send") {
      const config = bookingEmailConfig();
      if (!config) return json({ error: "Campaign email relay is not configured." }, 503);
      const { data: campaign, error: campaignError } = await db.from("email_campaigns")
        .select("subject,message,segment,poster_url").eq("id", input.id).maybeSingle();
      if (campaignError) throw campaignError;
      if (!campaign) return json({ error: "Campaign not found." }, 404);
      const posterUrl = campaign.poster_url;
      const inlinePoster = posterUrl && await relaySupportsPosters(config) ? posterUrl : null;
      const { data: jobs, error } = await db.rpc("claim_email_campaign_batch", { p_campaign: input.id });
      if (error) throw error;
      const body = campaign.segment === "account_notice" ? campaign.message
        : campaign.message + "\n\nManage offer emails: " + siteOrigin() + "/subscription#email-preferences";
      const posterLink = posterUrl && !inlinePoster ? "\n\nMovie poster: " + posterUrl : "";
      const message = body.length + posterLink.length <= 4000 ? body + posterLink : body;
      await Promise.all(jobs.map(async (job: { id: string; recipient: string | null }) => {
        let outcome = "skipped";
        if (job.recipient) {
          outcome = "uncertain";
          try {
            const response = await fetch(config.endpoint, {
              method: "POST", redirect: "error", signal: AbortSignal.timeout(11000),
              headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
              body: JSON.stringify({ id: job.id, recipient: job.recipient, subject: campaign.subject,
                message, poster_url: inlinePoster, campaign: true }),
            });
            const result = await response.json().catch(() => null);
            if (response.ok && result?.outcome === "accepted") outcome = "accepted";
            else if (["rejected", "invalid", "unauthorized", "unavailable", "retry"].includes(result?.outcome)) outcome = "failed";
          } catch { /* An uncertain delivery must not be sent twice. */ }
        }
        const updated = await db.from("email_campaign_deliveries").update({ outcome })
          .eq("id", job.id).eq("outcome", "sending");
        if (updated.error) throw updated.error;
      }));
    }
    const { data, error } = await db.rpc("email_campaign_counts", { p_campaign: input.id });
    if (error) throw error;
    return json({ counts: data });
  } catch (error) {
    console.error("Email campaign failed", (error as { code?: string })?.code);
    return json({ error: "Could not complete the campaign request." }, 500);
  }
});

function validPoster(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

async function relaySupportsPosters(config: { endpoint: string; token: string }): Promise<boolean> {
  try {
    const url = new URL(config.endpoint);
    url.searchParams.set("capabilities", "1");
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + config.token },
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    return response.ok && (await response.json()).campaign_posters === true;
  } catch {
    return false;
  }
}
