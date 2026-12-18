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
      return json({ campaigns: data, smtp_ready: Boolean(bookingEmailConfig()) });
    }
    if (input.action === "preview" || input.action === "queue") {
      if (!["all", "inactive", "checkout", "paid"].includes(input.segment) ||
          !Number.isSafeInteger(input.days) || input.days < 1 || input.days > 90) {
        return json({ error: "Choose an audience and a lookback from 1 to 90 days." }, 400);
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
      const { data, error } = await db.rpc("queue_email_campaign", {
        p_subject: subject, p_message: message, p_segment: input.segment, p_days: input.days,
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
        .select("subject,message").eq("id", input.id).maybeSingle();
      if (campaignError) throw campaignError;
      if (!campaign) return json({ error: "Campaign not found." }, 404);
      const { data: jobs, error } = await db.rpc("claim_email_campaign_batch", { p_campaign: input.id });
      if (error) throw error;
      const message = campaign.message + "\n\nManage offer emails: " + siteOrigin() + "/subscription#email-preferences";
      await Promise.all(jobs.map(async (job: { id: string; recipient: string | null }) => {
        let outcome = "skipped";
        if (job.recipient) {
          outcome = "uncertain";
          try {
            const response = await fetch(config.endpoint, {
              method: "POST", redirect: "error", signal: AbortSignal.timeout(11000),
              headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
              body: JSON.stringify({ id: job.id, recipient: job.recipient, subject: campaign.subject, message }),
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
