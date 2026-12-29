import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sharedSeatMap, type SeatMapStore } from "./share.ts";
import { FeedRefusedError, fetchSeatsMovieLayout, layoutUrl, seatsMovieLayoutUrl } from "../seat-layout/seats-movie.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

function seatMapStore(): SeatMapStore {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const check = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  return {
    read: async (key) => check(await db.from("seat_maps").select("layout, fetched_at, loading").eq("show_key", key).maybeSingle()),
    claim: async (key) => check(await db.rpc("claim_seat_map", { p_key: key })) === true,
    save: async (key, layout) => {
      check(await db.from("seat_maps").update({ layout, fetched_at: new Date().toISOString(), loading: false }).eq("show_key", key));
      // Now and then, clear out shows nobody has opened for a day.
      if (Math.random() < 0.02) {
        check(await db.from("seat_maps").delete().lt("tried_at", new Date(Date.now() - 86_400_000).toISOString()));
      }
    },
    release: async (key) => { check(await db.from("seat_maps").update({ loading: false }).eq("show_key", key)); },
  };
}

/** Stop asking the feed for a while, for every visitor, once it refuses. */
async function pauseFeed(seconds: number) {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const until = new Date(Date.now() + Math.min(600, Math.max(60, seconds)) * 1000).toISOString();
  const { error } = await db.from("seat_maps").upsert({ show_key: "paused", tried_at: until });
  if (error) console.error("Seat map pause was not saved", error.message);
}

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
    const key = [city.toLowerCase(), date, venue_code, event_code, session_id].join("|");
    const layout = await sharedSeatMap(seatMapStore(), key, () =>
      fetchSeatsMovieLayout(url, show).catch(async (error) => {
        if (error instanceof FeedRefusedError) await pauseFeed(error.retryAfter);
        throw error;
      }));
    if (layout) {
      // Maps saved before this change still carry the supplier's name.
      const { source: _source, ...publicLayout } = layout as Record<string, unknown>;
      return json(publicLayout);
    }
  } catch {
    // The frontend retains the exact provider booking page for this show.
  }
  return json({ available: false, reason: "show_map_missing" });
});
