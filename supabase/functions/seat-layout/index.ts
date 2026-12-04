import { districtRequest, districtRows } from "./district.ts";
import { seatfinderLayout } from "./seatfinder.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { platform, session_id, city, date, venue_code, event_code, movie_title, preferences, district_context } = await req.json();
    if (!["district", "bookmyshow"].includes(platform) ||
        typeof session_id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(session_id)) {
      return json({ error: "Invalid showtime" }, 400);
    }
    const districtFeed = platform === "district" ? Deno.env.get("DISTRICT_SEAT_FEED_URL") : undefined;
    const feed = districtFeed || Deno.env.get("LICENSED_SEAT_FEED_URL");
    const token = Deno.env.get(districtFeed ? "DISTRICT_SEAT_FEED_TOKEN" : "LICENSED_SEAT_FEED_TOKEN");
    if (!feed || !token) return json({ available: false });
    const districtPayload = platform === "district" ? districtRequest(district_context, session_id, event_code, city, date) : null;
    if (districtFeed && !districtPayload) return json({ available: false });
    const districtDirect = Boolean(districtFeed && Deno.env.get("DISTRICT_SEAT_FEED_FORMAT") === "direct");
    const url = new URL(feed);
    if (url.protocol !== "https:" || url.username || url.password) return json({ available: false });
    const rankedFeed = !districtFeed && Deno.env.get("LICENSED_SEAT_FEED_FORMAT") === "ranked";
    const seatfinderFeed = !districtFeed && Deno.env.get("LICENSED_SEAT_FEED_FORMAT") === "seatfinder";
    if (seatfinderFeed && (
      typeof venue_code !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(venue_code) ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof city !== "string" || !/^[a-z0-9-]{1,80}$/.test(city) ||
      typeof movie_title !== "string" || !movie_title.trim() || movie_title.length > 160
    )) return json({ available: false });
    const requestedSeats = Number(preferences?.count);
    const count = Number.isInteger(requestedSeats) && requestedSeats >= 1 && requestedSeats <= 6 ? requestedSeats : 2;
    if (rankedFeed) {
      if (platform !== "bookmyshow" || typeof event_code !== "string" || !/^ET\d+$/.test(event_code) ||
          typeof venue_code !== "string" || !/^[A-Z0-9]{1,16}$/i.test(venue_code) ||
          typeof city !== "string" || !/^[a-z0-9-]{1,80}$/.test(city) ||
          typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ available: false });
      url.pathname = url.pathname.replace(/\/$/, "") + "/" + event_code;
      url.searchParams.set("city", city);
      url.searchParams.set("date", date.replaceAll("-", ""));
      url.searchParams.set("sessions", venue_code + ":" + session_id);
      url.searchParams.set("n", String(count));
      url.searchParams.set("centre", preferences?.centreOnly ? "1" : "0");
      url.searchParams.set("notClose", preferences?.skipFront ? "1" : "0");
    }
    const response = await fetch(url, {
      method: rankedFeed ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: rankedFeed ? undefined : JSON.stringify(districtDirect ? districtPayload : {
        platform, session_id, city, date, venue_code, event_code,
        ...(seatfinderFeed ? { movie_title, detail: "full" } : {}),
        ...(districtPayload ? { district_payload: districtPayload } : {}),
      }),
    });
    if (!response.ok) return json({ available: false });
    let data = await response.json();
    if (seatfinderFeed) {
      data = seatfinderLayout(data, platform, venue_code, session_id, date);
      if (!data) return json({ available: false });
    }
    if (districtDirect) {
      const result = data?.data ?? data;
      if (!result?.seatLayout || String(result.cinemaInfo?.id) !== String(districtPayload!.cinemaId) ||
          String(result.movieInfo?.content_id) !== districtPayload!.contentId ||
          (result.sessionId != null && String(result.sessionId) !== session_id)) return json({ available: false });
      data = { platform, session_id, snapshot_at: new Date().toISOString(), seatLayout: result.seatLayout };
    }
    if (rankedFeed) {
      const sampledAt = Date.parse(data.fetched_at);
      const summaries = [data.picks, data.unscored].flatMap((items) => Array.isArray(items) ? items : []);
      const item = summaries.find((entry) => entry?.venue_code === venue_code && String(entry?.session_id) === session_id && entry?.event_code === event_code);
      const counts = item?.counts;
      if (!item || data.date_code !== date.replaceAll("-", "") || data.stale_since != null ||
          !Number.isFinite(sampledAt) || Math.abs(Date.now() - sampledAt) > 120_000 ||
          !Number.isInteger(counts?.total) || !Number.isInteger(counts?.available) ||
          counts.available < 0 || counts.total < counts.available) return json({ available: false });
      const seats = Array.isArray(item.seats) && item.seats.length === count &&
        item.seats.every((seat: unknown) => typeof seat === "string" && seat.length > 0 && seat.length <= 20) ? item.seats : [];
      const preview = Array.isArray(item.preview) && item.preview.length <= 100 &&
        item.preview.every((row: unknown) => typeof row === "string" && /^[012 ]{0,200}$/.test(row)) ? item.preview : [];
      return json({ available: true, snapshot_at: new Date(sampledAt).toISOString(), rows: [], summary: {
        available: counts.available, total: counts.total, seats, preview,
        row: typeof item.row === "string" ? item.row.slice(0, 20) : "",
        area: typeof item.area === "string" ? item.area.slice(0, 40) : "",
        price: Number.isFinite(item.price) && item.price > 0 ? item.price : null,
        score: Number.isFinite(item.score) ? Math.min(100, Math.max(0, item.score)) : 0,
      } });
    }
    const sampledAt = Date.parse(data.snapshot_at);
    if (data.platform !== platform || data.session_id !== session_id ||
        !Number.isFinite(sampledAt) || Math.abs(Date.now() - sampledAt) > 120_000) return json({ available: false });
    const sourceRows = Array.isArray(data.rows) ? data.rows : platform === "district"
      ? districtRows(data, Deno.env.get("DISTRICT_AVAILABLE_SEAT_STATUS") ?? "") : [];
    if (sourceRows.length > 100) return json({ available: false });

    const rows = sourceRows.flatMap((row: any) => {
      if (typeof row?.label !== "string" || !row.label.trim() || !Array.isArray(row.seats) || row.seats.length > 150) return [];
      const seen = new Set();
      const seats = row.seats.flatMap((s: any) => {
        if (typeof s?.label !== "string" || !s.label.trim() || !Number.isInteger(s.column) ||
            s.column < 1 || s.column > 200 || seen.has(s.column) ||
            !["available", "unavailable"].includes(s.status)) return [];
        seen.add(s.column);
        return [{
          label: s.label.slice(0, 20), column: s.column, status: s.status,
          block: typeof s.block === "string" ? s.block.slice(0, 30) : null,
        }];
      });
      return seats.length ? [{ label: row.label.slice(0, 20), seats }] : [];
    });
    return json({
      available: rows.length > 0,
      snapshot_at: new Date(sampledAt).toISOString(),
      rows,
    });
  } catch {
    return json({ available: false });
  }
});
