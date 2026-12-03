import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Public homepage stats: LIVE HYPE numbers + concurrent visitor count.
// No auth: the numbers are marketing stats, and the heartbeat table only
// stores a random per-browser session id.
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (req.method !== "POST") return new Response(null, { status: 405 });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    const body = await req.json().catch(() => ({} as any));
    const sessionId = String(body.session_id || "").slice(0, 64);

    // Heartbeat: remember this browser, drop abandoned sessions.
    if (!/^[a-zA-Z0-9-]{10,64}$/.test(sessionId) && body.heartbeat_only) {
      return new Response(null, { status: 400, headers: corsHeaders });
    }
    if (/^[a-zA-Z0-9-]{10,64}$/.test(sessionId)) {
      const { error } = await admin.from("site_visitors").upsert(
        { session_id: sessionId, last_seen: new Date().toISOString() },
        { onConflict: "session_id" }
      );
      if (error) throw error;
      const token = req.headers.get("Authorization")?.match(/^Bearer ([^ ]+\.[^ ]+\.[^ ]+)$/i)?.[1];
      if (token) {
        const { data: { user } } = await admin.auth.getUser(token);
        if (user) {
          const { error } = await admin.from("active_accounts").upsert({
            user_id: user.id, last_seen: new Date().toISOString(),
          });
          if (error) console.error("Could not record active account", error.code);
        }
      }
    }
    const deleteBefore = new Date(Date.now() - 60 * 60_000).toISOString();
    await Promise.all([
      admin.from("site_visitors").delete().lt("last_seen", deleteBefore),
      admin.from("active_accounts").delete().lt("last_seen", deleteBefore),
    ]);
    if (body.heartbeat_only) return new Response(null, { status: 204, headers: corsHeaders });

    const stale = new Date(Date.now() - 70_000).toISOString();
    const indiaOffsetMs = 330 * 60_000;
    const localDay = Math.floor((Date.now() + indiaOffsetMs) / 86_400_000);
    const sinceDay = new Date(localDay * 86_400_000 - indiaOffsetMs);

    const [visitors, fans, joinedToday] = await Promise.all([
      admin
        .from("site_visitors")
        .select("session_id", { count: "exact", head: true })
        .gt("last_seen", stale),
      admin.from("profiles").select("id", { count: "exact", head: true }),
      admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .gte("created_at", sinceDay.toISOString()),
    ]);

    const statError = visitors.error || fans.error || joinedToday.error;
    if (statError) throw statError;

    return new Response(
      JSON.stringify({
        ok: true,
        fans: fans.count ?? 0,
        joined_today: joinedToday.count ?? 0,
        visitors: visitors.count ?? 0,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("hype-stats error:", err);
    return new Response(JSON.stringify({ error: String(err?.message || err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
