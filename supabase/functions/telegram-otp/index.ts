import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const botUsername = Deno.env.get("TELEGRAM_BOT_USERNAME") || "Theatre_Movie_tracker_bot";
    // Friendly display name (Telegram first_name, set via BotFather /setname).
    const botDisplayName = Deno.env.get("TELEGRAM_BOT_DISPLAY_NAME") || "Movie_tracker";

    const alreadyConnected = (chat: number) =>
      `Already connected to chat ${chat}. Disconnect it first, then connect a different chat.`;

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Extract authorization token
    const authHeader = req.headers.get("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    let user: any = null;
    if (token) {
      const { data } = await supabaseAdmin.auth.getUser(token);
      user = data?.user || null;
    }

    const url = new URL(req.url);
    const method = req.method;
    let body: any = {};
    if (method === "POST") {
      try {
        body = await req.json();
      } catch (_) {
        body = {};
      }
    }

    const action = body.action || url.searchParams.get("action") || "status";

    // Action 1: Get Telegram status for user
    if (action === "status" || method === "GET") {
      if (!user) {
        return new Response(JSON.stringify({ ok: true, connected: false, reason: "unauthenticated" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: link } = await supabaseAdmin
        .from("telegram_links")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("telegram_chat_id, telegram_username")
        .eq("id", user.id)
        .maybeSingle();

      // The link row is authoritative. A profile-only chat id is trusted only
      // when no OTHER account owns that chat (one chat = one account); a stale
      // row from an older build is cleared instead of showing a false
      // "connected".
      let chatId: number | null = link?.telegram_chat_id ?? null;
      let tgUsername = link?.telegram_username ?? null;
      if (!chatId && profile?.telegram_chat_id) {
        const { data: foreign } = await supabaseAdmin
          .from("telegram_links")
          .select("user_id")
          .eq("telegram_chat_id", profile.telegram_chat_id)
          .neq("user_id", user.id)
          .maybeSingle();
        if (foreign) {
          await supabaseAdmin
            .from("profiles")
            .update({ telegram_chat_id: null, telegram_username: null })
            .eq("id", user.id);
        } else {
          chatId = profile.telegram_chat_id;
          tgUsername = profile.telegram_username;
        }
      }

      // Self-heal: linking writes BOTH rows. If one write was lost, rebuild it
      // so the account can never look disconnected while the chat still
      // receives its alerts.
      if (chatId) {
        if (!link?.telegram_chat_id) {
          const { error: healError } = await supabaseAdmin.from("telegram_links").upsert({
            user_id: user.id,
            telegram_chat_id: chatId,
            telegram_username: tgUsername,
            updated_at: new Date().toISOString(),
          }, { onConflict: "user_id" });
          if (healError) console.error("telegram link self-heal failed:", healError.message);
        }
        if (!profile?.telegram_chat_id) {
          await supabaseAdmin.from("profiles").update({
            telegram_chat_id: chatId,
            telegram_username: tgUsername,
          }).eq("id", user.id);
        }
      }

      return new Response(
        JSON.stringify({
          ok: true,
          connected: !!chatId,
          bot_username: botUsername,
          bot_display_name: botDisplayName,
          link: chatId
            ? {
                telegram_chat_id: chatId,
                telegram_username: tgUsername,
                connected_at: link?.connected_at || null,
              }
            : null,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Action 2: Generate OTP
    if (action === "generate") {
      if (!user) {
        return new Response(
          JSON.stringify({ ok: false, error: "Please log in to link your Telegram account" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Already connected? One account ↔ one chat: refuse instead of quietly
      // pointing the account at a second chat.
      const { data: existing } = await supabaseAdmin
        .from("telegram_links")
        .select("telegram_chat_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (existing?.telegram_chat_id) {
        return new Response(
          JSON.stringify({
            ok: false,
            connected: true,
            error: alreadyConnected(Number(existing.telegram_chat_id)),
            link: { telegram_chat_id: Number(existing.telegram_chat_id) },
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Generate a clean 6-digit numeric OTP
      const otpCode = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString(); // 15 mins

      // Invalidate any existing unused OTPs for this user
      await supabaseAdmin
        .from("telegram_otps")
        .update({ is_used: true })
        .eq("user_id", user.id)
        .eq("is_used", false);

      // Insert new OTP
      const { error: insertError } = await supabaseAdmin.from("telegram_otps").insert({
        user_id: user.id,
        otp_code: otpCode,
        expires_at: expiresAt,
        is_used: false,
      });

      if (insertError) {
        throw new Error(insertError.message);
      }

      const botUrl = `https://t.me/${botUsername}?start=${otpCode}`;

      return new Response(
        JSON.stringify({
          ok: true,
          otp: otpCode,
          expires_at: expiresAt,
          bot_username: botUsername,
          bot_display_name: botDisplayName,
          telegram_url: botUrl,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Action 3: Disconnect Telegram
    if (action === "disconnect") {
      if (!user) {
        return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabaseAdmin.from("telegram_links").delete().eq("user_id", user.id);
      await supabaseAdmin
        .from("profiles")
        .update({ telegram_chat_id: null, telegram_username: null })
        .eq("id", user.id);
      // Stop delivery as well — otherwise the scanner would keep using the
      // chat id stored on each alert after the account was unlinked.
      await supabaseAdmin
        .from("alerts")
        .update({ telegram_chat_id: null })
        .eq("user_id", user.id);

      return new Response(JSON.stringify({ ok: true, message: "Telegram unlinked" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Typing a chat id proves nothing about who owns it, so linking only
    // happens when that chat sends the bot a code (see telegram-webhook).
    if (action === "connect_manual" || action === "connect") {
      return new Response(
        JSON.stringify({ ok: false, error: "Connecting by chat ID is no longer available. Generate a code and send it to the bot." }),
        { status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ ok: false, error: `Unknown action: ${action}` }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("telegram-otp failed:", err);
    return new Response(
      JSON.stringify({ ok: false, error: "Something went wrong. Please try again." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
