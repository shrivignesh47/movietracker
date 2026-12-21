import { layoutUrl, normalizeSeatsMovieLayout, seatsMovieLayoutUrl } from "../seat-layout/seats-movie.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const { platform, city, date, venue_code, event_code, session_id } = input ?? {};
  const fields = [city, date, venue_code, event_code, session_id];
  if (platform !== "bookmyshow" || fields.some((field) => typeof field !== "string") ||
      !/^[a-z0-9-]{1,80}$/i.test(city) || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^[a-z0-9]{1,16}$/i.test(venue_code) || !/^ET\d{1,18}$/.test(event_code) ||
      !/^\d{1,24}$/.test(session_id)) return json({ error: "Invalid showtime" }, 400);
  const calendarDate = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(calendarDate.valueOf()) || calendarDate.toISOString().slice(0, 10) !== date) {
    return json({ error: "Invalid show date" }, 400);
  }

  const show = { city, date, venue_code, event_code, session_id };
  const configuredFeed = Deno.env.get("BOOKMYSHOW_SEAT_FEED_FORMAT") === "layout"
    ? Deno.env.get("BOOKMYSHOW_SEAT_FEED_URL") : undefined;
  try {
    const url = layoutUrl(configuredFeed || seatsMovieLayoutUrl, show);
    const reply = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (reply.ok) {
      const layout = normalizeSeatsMovieLayout(await reply.json(), show);
      if (layout) return json(layout);
    }
  } catch {
    // The frontend retains the exact provider booking page for this show.
  }
  return json({ available: false, reason: "show_map_missing" });
});
