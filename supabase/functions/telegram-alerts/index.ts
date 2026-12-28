import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

const testMessage =
  `🔔 *MovieTracker Test Alert* 🔔\n\n` +
  `✅ Your Telegram account is successfully connected to *MovieTracker*!\n\n` +
  `Whenever tickets open for your tracked movies at your chosen theaters, you will receive an instant alert right here! 🎬🍿`;

// Sends one fixed test message to the caller's own linked chat. The recipient
// and the text never come from the request: anything else would let any account
// send messages to other people as our bot.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return json({ ok: false, error: "Sign in required" }, 401);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ ok: false, error: "Sign in required" }, 401);

    const { data: link, error } = await admin.from("telegram_links")
      .select("telegram_chat_id").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!link?.telegram_chat_id) {
      return json({ ok: false, error: "Connect Telegram before sending a test alert" }, 409);
    }

    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) return json({ ok: false, error: "Telegram is not configured" }, 503);
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: link.telegram_chat_id, text: testMessage, parse_mode: "Markdown" }),
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json();
    if (!result.ok) return json({ ok: false, error: result.description || "Telegram could not send the message" }, 502);
    return json({ ok: true, messageId: result.result?.message_id });
  } catch (error) {
    console.error("Test alert failed", (error as { code?: string })?.code);
    return json({ ok: false, error: "Could not send the test alert" }, 500);
  }
});
