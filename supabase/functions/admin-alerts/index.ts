import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

async function telegramProbe(token: string, method: "getMe" | "getWebhookInfo") {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const body = await response.json();
    return body.ok ? body.result : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const startedAt = performance.now();
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return json({ error: "Sign in required" }, 401);

    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: "Sign in required" }, 401);
    const { data: profile, error: roleError } = await db.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (roleError) throw roleError;
    const superadmin = profile?.role === "superadmin";
    const view = new URL(req.url).searchParams.get("view");
    if (!superadmin && !(profile?.role === "subadmin" && ["health", "operations"].includes(view || ""))) {
      return json({ error: "Admin access required" }, 403);
    }

    if (view === "operations") {
      const { data, error } = await db.rpc("admin_operations", { p_include_billing: superadmin });
      if (error) throw error;
      return json({ operations: data, server_ms: Math.round(performance.now() - startedAt) });
    }

    if (view === "health") {
      const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
      const [scanner, links, bot, webhook, deliveryQueue] = await Promise.all([
        db.from("scanner_state").select("last_run_at,last_run_ms,locked_at").eq("id", 1).maybeSingle(),
        db.from("telegram_links").select("id", { count: "exact", head: true }).not("telegram_chat_id", "is", null),
        botToken ? telegramProbe(botToken, "getMe") : null,
        botToken ? telegramProbe(botToken, "getWebhookInfo") : null,
        db.rpc("scanner_queue_health"),
      ]);
      if (scanner.error || links.error) throw scanner.error || links.error;

      return json({
        scanner: scanner.data,
        delivery_queue: deliveryQueue.error ? null : deliveryQueue.data,
        server_ms: Math.round(performance.now() - startedAt),
        telegram: {
          status: !botToken ? "Not configured" : bot ? "Reachable" : "Unavailable",
          username: bot?.username ?? null,
          webhook: webhook ? (webhook.url ? "Configured" : "Missing") : "Unknown",
          pending_updates: webhook?.pending_update_count ?? null,
          last_webhook_error_at: webhook?.last_error_date
            ? new Date(webhook.last_error_date * 1000).toISOString() : null,
          linked_accounts: links.count,
        },
      });
    }

    const { data: alerts, error } = await db.from("alerts")
      .select("*, profiles(email, name)").order("created_at", { ascending: false });
    if (error) throw error;
    return json({ alerts });
  } catch {
    return json({ error: "Could not load admin data" }, 500);
  }
});
