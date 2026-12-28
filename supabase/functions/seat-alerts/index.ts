import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { districtRequest } from "../seat-layout/district.ts";
import { bestSeats, GOOD_VIEW_SCORE, showStart } from "./seats.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

async function create(admin: any, req: Request, input: any) {
  const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  const { data } = token ? await admin.auth.getUser(token) : { data: null };
  const user = data?.user;
  if (!user) return json({ code: "sign_in", error: "Sign in to get seat alerts." }, 401);

  const session_id = text(input.session_id, 80);
  const show_time = text(input.show_time, 12);
  const venue_code = text(input.venue_code, 80);
  const movie_title = text(input.movie_title, 160);
  const theatre_name = text(input.theatre_name, 160);
  const seats = Number(input.seats);
  const starts = showStart(String(input.date ?? ""), show_time);
  // Only known District fields are kept from the request.
  const request = districtRequest(input.district_context ?? {}, session_id, input.event_code, input.city, input.date);
  if (!request || !starts || !/^[A-Za-z0-9_-]{1,80}$/.test(session_id) || !/^[A-Za-z0-9_-]{1,80}$/.test(venue_code) ||
      !movie_title || !theatre_name || !Number.isInteger(seats) || seats < 1 || seats > 6) {
    return json({ code: "invalid", error: "This show can’t be watched." }, 400);
  }
  if (starts.getTime() <= Date.now()) return json({ code: "started", error: "This show has already started." }, 409);

  const { data: link, error: linkError } = await admin.from("telegram_links")
    .select("telegram_chat_id").eq("user_id", user.id).maybeSingle();
  if (linkError) throw linkError;
  if (!link?.telegram_chat_id) {
    return json({ code: "telegram", error: "Connect Telegram first, so we can message you." }, 409);
  }

  const { cinemaId, providerId, moviecode, movieFormatCode, screenFormat, freeSeating } = request as any;
  const { data: id, error } = await admin.rpc("create_seat_alert", { p_user: user.id, p_alert: {
    session_id, city: input.city, venue_code, event_code: input.event_code.toUpperCase(), show_date: input.date,
    district_context: { cinemaId, providerId, moviecode, movieFormatCode, screenFormat, freeSeating },
    movie_title, theatre_name, show_time, starts_at: starts.toISOString(), seats,
  } });
  if (error) throw error;
  return id ? json({ ok: true, id })
    : json({ code: "limit", error: "You can watch 3 shows at a time. Remove one in My Alerts." }, 409);
}

async function seatMap(alert: any) {
  try {
    const key = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/seat-layout`, {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        platform: "district", session_id: alert.session_id, city: alert.city, date: alert.show_date,
        venue_code: alert.venue_code, event_code: alert.event_code, district_context: alert.district_context,
      }),
    });
    const layout = await response.json();
    return layout?.available && Array.isArray(layout.rows) ? layout : null;
  } catch {
    return null;
  }
}

async function notify(admin: any, alert: any, best: NonNullable<ReturnType<typeof bestSeats>>) {
  const set = async (values: Record<string, unknown>, from: string) => {
    const { data, error } = await admin.from("seat_alerts").update(values)
      .eq("id", alert.id).eq("status", from).select("id");
    if (error) throw error;
    return Boolean(data?.length);
  };
  const { data: link, error } = await admin.from("telegram_links")
    .select("telegram_chat_id").eq("user_id", alert.user_id).maybeSingle();
  if (error) throw error;
  if (!link?.telegram_chat_id) { await set({ status: "failed" }, "watching"); return false; }
  // Claimed before sending, so a crash can never send the same message twice.
  if (!await set({ status: "sending", attempts: alert.attempts + 1 }, "watching")) return false;

  const row = best.row.split("·").pop()!.trim();
  const labels = best.seats.map(({ label }) => label.toUpperCase().startsWith(row.toUpperCase()) ? label : row + label);
  const priced = best.seats.every(({ price }) => Number.isFinite(price));
  const total = best.seats.reduce((sum, { price }) => sum + (price ?? 0), 0);
  const url = new URL(`/movies/district/${alert.event_code}`, Deno.env.get("SITE_URL") || "https://movietracker.webuildin.tech");
  url.searchParams.set("city_code", alert.city);
  url.searchParams.set("date", alert.show_date);
  const message = `💺 Good seats just opened\n\n🎬 ${alert.movie_title}\n🎭 ${alert.theatre_name}\n` +
    `📅 ${alert.show_date}, ${alert.show_time}\n\n${labels.join(", ")} · view ${best.score}/100` +
    `${priced ? ` · ₹${total.toLocaleString("en-IN")}` : ""}\n\nSeats can go quickly. See them here:\n${url.href}`;
  try {
    const response = await fetch(`https://api.telegram.org/bot${Deno.env.get("TELEGRAM_BOT_TOKEN")}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ chat_id: link.telegram_chat_id, text: message }),
    });
    const result = await response.json();
    if (result.ok) {
      await set({ status: "sent", sent_at: new Date().toISOString() }, "sending");
      return true;
    }
    // Telegram refused it, so nothing was delivered. Retry only when it asked us to slow down.
    await set({ status: result.error_code === 429 && alert.attempts < 4 ? "watching" : "failed" }, "sending");
  } catch {
    await set({ status: "uncertain" }, "sending"); // It may have arrived: never repeat it.
  }
  return false;
}

async function scan(admin: any) {
  const { data: alerts, error } = await admin.rpc("claim_seat_alerts", { p_limit: 60 });
  if (error) throw error;
  const shows = new Map<string, any[]>();
  for (const alert of alerts ?? []) {
    const key = JSON.stringify([alert.session_id, alert.venue_code, alert.show_date]);
    shows.set(key, [...(shows.get(key) ?? []), alert]);
  }
  const queue = [...shows.values()];
  let sent = 0;
  let failed = 0;
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (let group = queue.shift(); group; group = queue.shift()) {
      const layout = await seatMap(group[0]); // One map per show, however many people watch it.
      for (const alert of layout ? group : []) {
        const best = bestSeats(layout.rows, alert.seats, layout.screen_side);
        if (!best || best.score < GOOD_VIEW_SCORE) continue;
        try {
          if (await notify(admin, alert, best)) sent++;
        } catch (problem) {
          failed++;
          console.error("Seat alert failed", alert.id, (problem as { code?: string })?.code);
        }
      }
    }
  }));
  return json({ ok: true, checked: alerts?.length ?? 0, shows: shows.size, sent, failed });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const secret = Deno.env.get("CRON_SECRET");
    if (secret && req.headers.get("x-cron-secret") === secret) return await scan(admin);
    const input = await req.json().catch(() => null);
    if (input?.action !== "create") return json({ code: "invalid", error: "Unknown request" }, 400);
    return await create(admin, req, input);
  } catch (error) {
    console.error("Seat alerts failed", (error as { code?: string })?.code);
    return json({ code: "server", error: "Could not set the seat alert. Try again." }, 500);
  }
});
