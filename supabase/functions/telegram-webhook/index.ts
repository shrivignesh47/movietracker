import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function sendTelegram(botToken: string, chatId: number | string, text: string, extra: any = {}) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "Markdown",
        ...extra,
      }),
    });
    return await res.json();
  } catch (e) {
    console.error("sendTelegram error:", e);
    return null;
  }
}

function trackerState(alert: {
  status?: string; is_active?: boolean; tracking_expires_at?: string;
  last_notified_at?: string; last_check_note?: string; telegram_delivery?: string; email_delivery?: string;
}) {
  if (alert.status === "triggered" || alert.last_notified_at || alert.telegram_delivery === "sent" ||
      alert.email_delivery === "accepted") return "triggered";
  if (alert.status === "expired" || (alert.tracking_expires_at && Date.parse(alert.tracking_expires_at) <= Date.now())) return "expired";
  if (alert.is_active && alert.last_check_note === "Booking open. Telegram delivery queued.") return "queued";
  return alert.is_active ? "watching" : "paused";
}

const notificationTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium",
});

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) {
      return new Response(JSON.stringify({ ok: false, error: "TELEGRAM_BOT_TOKEN missing" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Only accept updates signed with our webhook secret (set via setWebhook).
    const expectedSecret = Deno.env.get("CRON_SECRET");
    const providedSecret = req.headers.get("x-telegram-bot-api-secret-token");
    if (!expectedSecret || providedSecret !== expectedSecret) {
      return new Response(JSON.stringify({ ok: false, error: "invalid webhook secret" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const body = await req.json().catch(() => null);
    const callback = body?.callback_query;
    if (callback) {
      const receiptId = typeof callback.data === "string"
        ? callback.data.match(/^receipt:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)?.[1]
        : null;
      const chat = callback.message?.chat;
      const messageId = callback.message?.message_id;
      let recorded = false;
      if (receiptId && chat?.type === "private" && chat.id === callback.from?.id &&
          Number.isSafeInteger(chat.id) && Number.isSafeInteger(messageId) && messageId > 0) {
        const { data, error } = await supabaseAdmin.rpc("acknowledge_alert_delivery", {
          p_id: receiptId, p_chat_id: chat.id, p_message_id: messageId,
        });
        if (error) return new Response("Could not record acknowledgement", { status: 503 });
        recorded = data === true;
      }
      if (typeof callback.id === "string") {
        // Telegram accepts Bot API method calls in the webhook response.
        return Response.json({
          method: "answerCallbackQuery",
          callback_query_id: callback.id,
          text: recorded ? "Receipt confirmed. Thank you!" : "This alert receipt could not be confirmed.",
        }, { headers: corsHeaders });
      }
      return Response.json({ ok: true }, { headers: corsHeaders });
    }
    if (!body || !body.message) {
      return new Response(JSON.stringify({ ok: true, note: "No message in update" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const msg = body.message;
    const chatId = msg.chat?.id;
    const fromUser = msg.from;
    // Strip the "@botname" Telegram appends to commands used in groups.
    const text = (msg.text || "").trim().replace(/^\/([A-Za-z0-9_]+)@[A-Za-z0-9_]+/, "/$1");
    const username = fromUser?.username || "";
    const firstName = fromUser?.first_name || "Movie Fan";

    if (!chatId || !text) {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Helper: attempt OTP verification.
    // Multi-user safe: candidates are filtered to UNUSED + UNexpired codes so
    // an older row with the same digits (another account's code, or one this
    // user already consumed) can never shadow a live one, and the code is
    // claimed with a conditional UPDATE so two messages processed at the same
    // time can never both succeed.
    const tryVerifyOtp = async (code: string) => {
      const cleanCode = code.replace(/[^0-9]/g, "");
      if (cleanCode.length !== 6) return null;

      const { data: candidates, error } = await supabaseAdmin
        .from("telegram_otps")
        .select("*, profiles:user_id(id, email, name)")
        .eq("otp_code", cleanCode)
        .order("created_at", { ascending: false })
        .limit(5);

      if (error || !candidates?.length) {
        return { status: "not_found" };
      }

      const now = Date.now();
      const live = candidates.find(
        (r: any) => !r.is_used && new Date(r.expires_at).getTime() > now
      );
      if (!live) {
        return { status: candidates.some((r: any) => r.is_used) ? "already_used" : "expired" };
      }

      // ---- "already connected" rules (checked BEFORE the code is consumed,
      // so the same code stays valid and can be re-sent right after /disconnect) ----
      // a) This chat already belongs to a DIFFERENT website account.
      const { data: chatLink } = await supabaseAdmin
        .from("telegram_links")
        .select("user_id, profiles:user_id(email)")
        .eq("telegram_chat_id", chatId)
        .maybeSingle();
      if (chatLink && chatLink.user_id !== live.user_id) {
        return { status: "chat_taken", accountEmail: chatLink.profiles?.email ?? null };
      }
      // Same rule via a profile that still carries the chat (older rows).
      const { data: chatProfile } = await supabaseAdmin
        .from("profiles")
        .select("id, email")
        .eq("telegram_chat_id", chatId)
        .neq("id", live.user_id)
        .maybeSingle();
      if (chatProfile) {
        return { status: "chat_taken", accountEmail: chatProfile.email ?? null };
      }

      // b) This website account is already connected to ANOTHER chat.
      const { data: ownLink } = await supabaseAdmin
        .from("telegram_links")
        .select("telegram_chat_id")
        .eq("user_id", live.user_id)
        .maybeSingle();
      if (ownLink?.telegram_chat_id && Number(ownLink.telegram_chat_id) !== Number(chatId)) {
        return { status: "account_taken", chatId: Number(ownLink.telegram_chat_id) };
      }

      // Atomic claim: `is_used false → true` must affect exactly one row.
      const { data: claimed } = await supabaseAdmin
        .from("telegram_otps")
        .update({ is_used: true })
        .eq("id", live.id)
        .eq("is_used", false)
        .select("id");
      if (!claimed?.length) {
        return { status: "already_used" };
      }

      const userId = live.user_id;
      const accountEmail: string | null = live.profiles?.email ?? null;

      // Link in telegram_links — 1:1 on both sides. A unique violation here
      // means another account claimed this chat in the same instant: give the
      // code back (so it can be reused after /disconnect) and report it.
      const { error: linkError } = await supabaseAdmin.from("telegram_links").upsert({
        user_id: userId,
        telegram_chat_id: chatId,
        telegram_username: username || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (linkError) {
        console.error("telegram link upsert failed:", linkError.message);
        await supabaseAdmin
          .from("telegram_otps")
          .update({ is_used: false })
          .eq("id", live.id)
          .eq("is_used", true);
        const { data: holder } = await supabaseAdmin
          .from("telegram_links")
          .select("profiles:user_id(email)")
          .eq("telegram_chat_id", chatId)
          .maybeSingle();
        return { status: "chat_taken", accountEmail: holder?.profiles?.email ?? null };
      }

      // Link in profiles
      await supabaseAdmin.from("profiles").update({
        telegram_chat_id: chatId,
        telegram_username: username || null,
      }).eq("id", userId);

      // Update any pending alerts of this user with missing chat ID
      await supabaseAdmin.from("alerts").update({
        telegram_chat_id: chatId,
      }).eq("user_id", userId).is("telegram_chat_id", null);

      return { status: "success", profile: live.profiles, accountEmail };
    };

    // ---- one message per refusal, each saying exactly how to continue ----
    const alreadyConnectedMessages = {
      chat_taken: (res: any) =>
        `🔒 *Chat already connected*\n\nThis Telegram chat is already connected to ${res?.accountEmail ? `\`${res.accountEmail}\`` : "another MovieTracker account"}.\n\n*To continue:* send \`/disconnect\` here to unlink it, then send your 6-digit code again (it stays valid until it expires).`,
      account_taken: (res: any) =>
        `🔒 *Account already connected*\n\nYour MovieTracker account is already connected to chat \`${res?.chatId}\`.\n\n*To continue:* open that chat and send \`/disconnect\` there (or disconnect from the website), then send your 6-digit code again.`,
    };

    const sendOtpResult = async (res: any, code: string) => {
      if (res?.status === "success") {
        await sendTelegram(botToken, chatId, connectedMessage(res));
        return;
      }
      if (res?.status === "chat_taken" || res?.status === "account_taken") {
        await sendTelegram(botToken, chatId, alreadyConnectedMessages[res.status](res));
        return;
      }
      if (res?.status === "already_used") {
        await sendTelegram(
          botToken,
          chatId,
          `⚠️ *OTP Already Used*\n\nThis code has already been claimed. Please generate a fresh OTP on the MovieTracker website.`
        );
        return;
      }
      if (res?.status === "expired") {
        await sendTelegram(
          botToken,
          chatId,
          `⏱️ *OTP Expired*\n\nThis OTP has expired. Please generate a fresh OTP on the MovieTracker website.`
        );
        return;
      }
      await sendTelegram(
        botToken,
        chatId,
        `❌ *Invalid OTP*\n\nWe could not find an active connection request for code \`${code}\`.\nPlease copy the 6-digit OTP generated from the website and try again.`
      );
    };

    // One confirmation text for both entry points (/start <code> and a bare
    // 6-digit code). It names WHICH website account got linked — a chat serves
    // exactly one account, so this is what tells them which one it is.
    const connectedMessage = (res: any) =>
      `🎉 *Account Connected Successfully!*\n\nHello *${firstName}* (@${username || "user"}), your Telegram is now linked to **MovieTracker**!` +
      (res?.accountEmail ? `\n\n🔐 Linked account: \`${res.accountEmail}\`` : "") +
      `\n\n🍿 *What happens now?*\n• Set alerts for any movie & theater on the website (e.g. *Avengers: Doomsday* at *Cinepolis*).\n• The second bookings open, you will receive an instant alert right here with the direct booking link!\n\n📋 *Helpful commands:*\n/alerts — View your tracked movies\n/cancel — Stop watching an alert\n/status — Check account connection\n/help — Show commands`;

    // 1) /start command (may include OTP e.g. /start 123456)
    if (text.startsWith("/start")) {
      const parts = text.split(/\s+/);
      const possibleOtp = parts[1] ? parts[1].replace("otp_", "").trim() : null;

      if (possibleOtp && possibleOtp.length === 6 && /^\d{6}$/.test(possibleOtp)) {
        const res = await tryVerifyOtp(possibleOtp);
        if (res) {
          await sendOtpResult(res, possibleOtp);
          return new Response(JSON.stringify({ ok: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // Default /start welcome message
      await sendTelegram(
        botToken,
        chatId,
        `👋 *Welcome to MovieTracker Bot!* 🎬\n\nI monitor **BookMyShow** and **District** ticket listings and alert you the exact minute bookings open for your favorite movies & theaters!\n\n🔑 *How to connect your account:*\n1. Log in to the **MovieTracker** website\n2. Go to **Telegram** or click **Set Alert**\n3. Click **Connect Telegram** to generate your 6-digit OTP\n4. Send your 6-digit OTP code directly here!\n\n💡 Example: \`482910\``
      );
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2) 6-digit OTP direct message
    if (/^\d{6}$/.test(text)) {
      const res = await tryVerifyOtp(text);
      await sendOtpResult(res, text);
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Resolve everything visible from THIS chat. Several website accounts can
    // share one Telegram chat, so commands must cover the linked user plus any
    // profile/alerts routed to this chat — not just the telegram_links row.
    const chatScopeFilter = async (): Promise<{ filter: string; userIds: string[] }> => {
      const { data: link } = await supabaseAdmin
        .from("telegram_links")
        .select("user_id")
        .eq("telegram_chat_id", chatId)
        .maybeSingle();
      const { data: chatProfiles } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("telegram_chat_id", chatId);
      const userIds = [
        ...new Set(
          [link?.user_id, ...(chatProfiles ?? []).map((p: any) => p.id)].filter(
            Boolean
          )
        ),
      ];
      const parts = [
        ...userIds.map((u) => `user_id.eq.${u}`),
        `telegram_chat_id.eq.${chatId}`,
      ];
      return { filter: parts.join(","), userIds };
    };

    // 3) /status command
    if (text === "/status") {
      const { data: link } = await supabaseAdmin
        .from("telegram_links")
        .select("*, profiles:user_id(email, name)")
        .eq("telegram_chat_id", chatId)
        .maybeSingle();

      const { filter, userIds } = await chatScopeFilter();
      const { data: tracked, error: statusError } = await supabaseAdmin
        .from("alerts")
        .select("status,is_active,tracking_expires_at,last_notified_at,last_check_note,telegram_delivery,email_delivery")
        .or(filter);

      if (!link && userIds.length === 0) {
        await sendTelegram(
          botToken,
          chatId,
          `ℹ️ *Status: Not Connected*\n\nThis Telegram account is not yet linked to MovieTracker.\n\nSend your 6-digit OTP from the website to connect!`
        );
      } else {
        const email = (link?.profiles as any)?.email || "Linked user";
        const counts = { watching: 0, triggered: 0, paused: 0, expired: 0, queued: 0 };
        for (const alert of tracked ?? []) counts[trackerState(alert)]++;
        await sendTelegram(
          botToken,
          chatId,
          `✅ Account connected\n\nUser: ${email}\n` +
          (statusError ? "Tracker status is temporarily unavailable." :
            `Watching: ${counts.watching}\nTriggered: ${counts.triggered}\nQueued: ${counts.queued}\nPaused: ${counts.paused}\nExpired: ${counts.expired}`) +
          "\n\nSend /alerts for individual tracker details.",
          { parse_mode: undefined },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 4) /alerts command — every alert this chat receives (any website account)
    if (text === "/alerts") {
      const { filter, userIds } = await chatScopeFilter();

      const { data: userAlerts } = await supabaseAdmin
        .from("alerts")
        .select("*")
        .or(filter)
        .order("created_at", { ascending: false });

      if (!userAlerts || userAlerts.length === 0) {
        await sendTelegram(
          botToken,
          chatId,
          userIds.length === 0
            ? `⚠️ Please connect your account first by sending your 6-digit OTP from the website.`
            : `🔔 *No Active Alerts*\n\nYou haven't set any movie alerts yet. Visit the website to track your first movie!`
        );
      } else {
        let msgText = `🔔 Your Tracked Movie Alerts (${userAlerts.length})\n\n`;
        userAlerts.forEach((a) => {
          const state = trackerState(a);
          const status = { triggered: "🚨 Triggered", expired: "Tracking ended", paused: "⏸️ Paused", watching: "🟢 Watching", queued: "Notification queued" }[state];
          msgText += `#${a.id} ${a.movie_title}\n`;
          msgText += `   📍 City: ${a.city_name || a.city_code} | Checks: BookMyShow + District\n`;
          if (a.theater_name) msgText += `   🎭 Theater: ${a.theater_name}\n`;
          if (a.target_date) msgText += `   📅 Show date: ${a.target_date}\n`;
          if (a.language) msgText += `   🗣️ Language: ${a.language}\n`;
          if (a.time_window) msgText += `   🕒 Time window: ${a.time_window} (IST)\n`;
          msgText += `   ⚡ Status: ${status}\n`;
          if (state === "triggered") {
            if (a.triggered_platform) msgText += `   Bookings opened on ${a.triggered_platform}\n`;
            if (a.last_notified_at) {
              const label = a.telegram_delivery === "sent" ? "Telegram sent" : "Notification recorded";
              msgText += `   ${label}: ${notificationTime.format(new Date(a.last_notified_at))} IST\n`;
            }
            if (a.delivery_acknowledged_at) msgText += `   Receipt confirmed: ${notificationTime.format(new Date(a.delivery_acknowledged_at))} IST\n`;
            if (a.email_delivery === "accepted") msgText += "   Email accepted\n";
            if (!a.last_notified_at && !a.delivery_acknowledged_at && a.email_delivery !== "accepted") {
              msgText += a.telegram_delivery === "failed" ? "   Telegram delivery failed\n" : "   Delivery unverified\n";
            }
          }
          msgText += "\n";
        });
        const firstActive = userAlerts.find((a) => trackerState(a) === "watching");
        if (firstActive) {
          msgText += `🛑 To stop watching one: /cancel #${firstActive.id} (or /cancel to see the list)`;
        }
        await sendTelegram(botToken, chatId, msgText, { parse_mode: undefined });
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 5) /cancel command — stop watching one alert (or list them)
    if (text === "/cancel" || text.startsWith("/cancel ")) {
      const { filter, userIds } = await chatScopeFilter();

      if (userIds.length === 0) {
        await sendTelegram(
          botToken,
          chatId,
          `⚠️ Please connect your account first by sending your 6-digit OTP from the website.`
        );
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const arg = text.split(/\s+/)[1]?.replace(/^#/, "") ?? "";

      // /cancel with no argument → show what can be cancelled
      if (!arg) {
        const { data: active } = await supabaseAdmin
          .from("alerts")
          .select("id, movie_title, city_name, city_code, theater_name, status, is_active, tracking_expires_at")
          .or(filter)
          .eq("is_active", true)
          .order("created_at", { ascending: false });

        const cancellable = (active ?? []).filter((a) => trackerState(a) === "watching");
        if (cancellable.length === 0) {
          await sendTelegram(
            botToken,
            chatId,
            `✅ *Nothing to cancel*\n\nYou have no active alerts right now.`
          );
        } else {
          let t = `🛑 *Cancel an alert*\n\nReply with the number to stop watching it:\n\n`;
          cancellable.forEach((a) => {
            t += `\`/cancel #${a.id}\` → *${a.movie_title}*\n`;
            t += `   📍 ${a.city_name || a.city_code}`;
            if (a.theater_name) t += ` | 🎭 ${a.theater_name}`;
            t += `\n`;
          });
          t += `\nOr send \`/cancel all\` to stop every alert.`;
          await sendTelegram(botToken, chatId, t);
        }
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // /cancel all → stop every active alert this chat receives
      if (arg.toLowerCase() === "all") {
        const { data: cancelled } = await supabaseAdmin
          .from("alerts")
          .update({ is_active: false })
          .or(filter)
          .eq("is_active", true)
          .not("status", "in", "(triggered,expired)")
          .select("id, movie_title");

        const n = cancelled?.length ?? 0;
        await sendTelegram(
          botToken,
          chatId,
          n === 0
            ? `✅ *Nothing to cancel*\n\nYou have no active alerts right now.`
            : `🛑 *Cancelled ${n} alert${n === 1 ? "" : "s"}*\n\nWe've stopped watching:\n${cancelled!
                .map((a) => `• *${a.movie_title}*`)
                .join("\n")}\n\nRe-enable or delete them anytime on the website.`
        );
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // /cancel <id> → stop one alert (only this user's)
      const alertId = Number(arg);
      if (!Number.isInteger(alertId) || alertId <= 0) {
        await sendTelegram(
          botToken,
          chatId,
          `❓ *Unknown alert*\n\nSend \`/cancel\` on its own to see your alert numbers, then reply \`/cancel #123\`.`
        );
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: target } = await supabaseAdmin
        .from("alerts")
        .select("id, movie_title, is_active, status, tracking_expires_at")
        .eq("id", alertId)
        .or(filter)
        .maybeSingle();

      if (!target) {
        await sendTelegram(
          botToken,
          chatId,
          `❓ *No alert #${alertId}*\n\nThat alert doesn't exist (or isn't yours). Send \`/cancel\` to see your list.`
        );
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (trackerState(target) !== "watching") {
        await sendTelegram(
          botToken,
          chatId,
          `ℹ️ *Tracker is not watching*\n\n*${target.movie_title}* (#${target.id}) is ${trackerState(target)}.`
        );
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await supabaseAdmin
        .from("alerts")
        .update({ is_active: false })
        .eq("id", target.id)
        .or(filter);

      await sendTelegram(
        botToken,
        chatId,
        `🛑 *Alert cancelled*\n\n*${target.movie_title}* (#${target.id}) — we've stopped watching it. No more messages for this alert.\n\nRe-enable it anytime from the website, or set a new one.`
      );
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 6) /help command
    if (text === "/help") {
      await sendTelegram(
        botToken,
        chatId,
        `🤖 *MovieTracker Bot Commands:*\n\n• Send \`123456\` (6-digit OTP) to link your account\n• /status — Check account connection\n• /alerts — List all your alerts\n• /cancel — Stop watching an alert (\`/cancel #id\` or \`/cancel all\`)\n• /help — Show this help message\n\nNeed to disconnect? You can disconnect anytime from the website or send /disconnect here.`
      );
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 7) /disconnect command — unlinks the chat everywhere so the website
    // (which re-reads this same data) flips to "Not linked" on its own.
    if (text === "/disconnect") {
      await supabaseAdmin.from("telegram_links").delete().eq("telegram_chat_id", chatId);
      await supabaseAdmin
        .from("profiles")
        .update({ telegram_chat_id: null, telegram_username: null })
        .eq("telegram_chat_id", chatId);
      // Delivery must stop too: the scanner's per-alert chat id is cleared,
      // otherwise a disconnected chat would keep receiving alerts.
      await supabaseAdmin
        .from("alerts")
        .update({ telegram_chat_id: null })
        .eq("telegram_chat_id", chatId);

      await sendTelegram(
        botToken,
        chatId,
        `🔌 *Account Disconnected*\n\nYour Telegram account has been unlinked from MovieTracker. You will not receive further alerts until you connect again.\n\nThe website now shows *Not linked* as well.`
      );
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Default response for unhandled text
    await sendTelegram(
      botToken,
      chatId,
      `👋 Hi *${firstName}*! Send your 6-digit OTP code from the MovieTracker website to connect, or type /help for commands.`
    );

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("webhook error:", err);
    return new Response(JSON.stringify({ ok: false, error: err?.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
