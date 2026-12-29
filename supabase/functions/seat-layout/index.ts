import { districtAvailability, districtRequest, districtRows, districtSession } from "./district.ts";
import { physicalSeatColumn, rowGeometry, seatAisles } from "./geometry.ts";
import { seatfinderLayout } from "./seatfinder.ts";
import { layoutUrl, normalizeSeatsMovieLayout, seatsMovieLayoutUrl } from "./seats-movie.ts";
import { bmsDoTransLayout } from "./do-trans.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });
/** The exact reason is for the function logs; visitors only learn that there is no map. */
const unavailable = (reason: string) => {
  console.warn("Seat map unavailable:", reason);
  return json({ available: false });
};
const districtLayoutUrl = "https://www.district.in/gw/consumer/movies/v1/select-seat?version=3&site_id=1&channel=web&child_site_id=1&platform=district";

// District accepts any guest token in this format on select-seat (verified live:
// HTTP 200 with the same body as the real site). Same shape as scrape-theaters.
function guestToken(): string {
  let digits = "";
  for (let i = 0; i < 18; i++) digits += Math.floor(Math.random() * 10);
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let suffix = "";
  for (let i = 0; i < 11; i++) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${Date.now()}_${digits}_${suffix}`;
}

export async function handleSeatLayout(req: Request, getEnv: (name: string) => string | undefined) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { platform, session_id, city, date, venue_code, event_code, movie_title, preferences, district_context } = await req.json();
    if (!["district", "bookmyshow"].includes(platform) ||
        typeof session_id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(session_id)) {
      return json({ error: "Invalid showtime" }, 400);
    }
    if (typeof venue_code !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(venue_code) ||
        typeof event_code !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(event_code) ||
        typeof city !== "string" || !/^[a-z0-9-]{1,80}$/i.test(city) ||
        typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return unavailable("incomplete_show");
    const districtFeed = platform === "district" ? getEnv("DISTRICT_SEAT_FEED_URL") : undefined;
    const bmsFeed = platform === "bookmyshow" ? getEnv("BOOKMYSHOW_SEAT_FEED_URL") : undefined;
    const prefix = districtFeed ? "DISTRICT_SEAT_FEED" : bmsFeed ? "BOOKMYSHOW_SEAT_FEED" : "LICENSED_SEAT_FEED";
    const publicLayout = platform === "bookmyshow" && !bmsFeed;
    const configuredFeed = districtFeed || bmsFeed || (publicLayout ? undefined : getEnv("LICENSED_SEAT_FEED_URL"));
    const publicDistrict = platform === "district" && !configuredFeed;
    const feed = configuredFeed || (publicLayout ? seatsMovieLayoutUrl : publicDistrict ? districtLayoutUrl : undefined);
    const token = platform === "district" && !publicDistrict ? getEnv(prefix + "_TOKEN") : undefined;
    const format = publicLayout ? "layout" : getEnv(prefix + "_FORMAT");
    const layoutFeed = platform === "bookmyshow" && format === "layout";
    if (!feed || (platform === "district" && !publicDistrict && !token)) return unavailable("feed_not_configured");
    const districtPayload = platform === "district" ? districtRequest(district_context, session_id, event_code, city, date) : null;
    const districtDirect = publicDistrict || Boolean(districtFeed && format === "direct");
    if ((districtFeed || districtDirect) && !districtPayload) return unavailable("incomplete_show");
    const show = { city, date, venue_code, session_id, event_code };
    const url = layoutFeed ? layoutUrl(feed, show) : new URL(feed);
    if (url.protocol !== "https:" || url.username || url.password) return json({ available: false });
    if (layoutFeed) {
      // seats.movie first — unchanged. When it has no (fresh) map for this
      // show, read the layout from BookMyShow's doTrans directly so the
      // existing SeatViewer still opens. District flow is not touched here.
      try {
        const layoutResponse = await fetch(url, {
          method: "GET", redirect: "error", signal: AbortSignal.timeout(5000),
        });
        if (layoutResponse.ok) {
          const layout = normalizeSeatsMovieLayout(await layoutResponse.json(), show);
          if (layout) return json(layout);
        }
      } catch { /* fall through to the doTrans layout */ }
      const direct = await bmsDoTransLayout(show, getEnv);
      return direct ? json(direct) : unavailable("show_map_missing");
    }
    const rankedFeed = !districtFeed && format === "ranked";
    const seatfinderFeed = !districtFeed && format === "seatfinder";
    if (seatfinderFeed && (typeof movie_title !== "string" || !movie_title.trim() ||
        movie_title.length > 160)) return json({ available: false });
    const requestedSeats = Number(preferences?.count);
    const count = Number.isInteger(requestedSeats) && requestedSeats >= 1 && requestedSeats <= 6 ? requestedSeats : 2;
    if (rankedFeed) {
      if (platform !== "bookmyshow" || typeof event_code !== "string" || !/^ET\d+$/.test(event_code) ||
          !/^[A-Z0-9]{1,16}$/i.test(venue_code)) return json({ available: false });
      url.pathname = url.pathname.replace(/\/$/, "") + "/" + event_code;
      url.searchParams.set("city", city);
      url.searchParams.set("date", date.replaceAll("-", ""));
      url.searchParams.set("sessions", venue_code + ":" + session_id);
      url.searchParams.set("n", String(count));
      url.searchParams.set("centre", preferences?.centreOnly ? "1" : "0");
      url.searchParams.set("notClose", preferences?.skipFront ? "1" : "0");
    }
    const response = await fetch(url, {
      method: rankedFeed || layoutFeed ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        // select-seat answers 401 "Access token not found" without a guest token.
        ...(publicDistrict ? { "x-guest-token": guestToken(), "x-app-type": "ed_mweb", "api_source": "district" } : {}),
        "Content-Type": "application/json", "Cache-Control": "no-cache",
      },
      body: rankedFeed || layoutFeed ? undefined : JSON.stringify(districtDirect ? districtPayload : {
        platform, session_id, city, date, venue_code, event_code,
        ...(seatfinderFeed ? { movie_title, detail: "full" } : {}),
        ...(districtPayload ? { district_payload: districtPayload } : {}),
      }),
    });
    if (response.status === 401 || response.status === 403) return unavailable("provider_access_required");
    if (!response.ok) return unavailable("provider_unavailable");
    let data = await response.json();
    if (layoutFeed) {
      const layout = normalizeSeatsMovieLayout(data, show);
      return layout ? json(layout) : unavailable("show_map_missing");
    }
    if (seatfinderFeed) {
      data = seatfinderLayout(data, platform, venue_code, session_id, date);
      if (!data) return unavailable("show_map_missing");
    }
    if (districtDirect) {
      const result = data?.data ?? data;
      if (!result?.seatLayout || result.seatLayout.errorState || result.freeSeating === true ||
          String(result.cinemaInfo?.id) !== String(districtPayload!.cinemaId) ||
          String(result.cinemaInfo?.id) !== venue_code ||
          String(result.movieInfo?.content_id) !== districtPayload!.contentId ||
          (result.sessionId != null && String(result.sessionId) !== session_id)) return json({ available: false });
      data = {
        platform, session_id, snapshot_at: new Date().toISOString(),
        screen_side: result.screenAtTopSeatLayout === true ? "top" : "bottom",
        seatLayout: result.seatLayout, cinemaInfo: result.cinemaInfo,
      };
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
        (platform === "bookmyshow" && !seatfinderFeed &&
          (data.city !== city || data.venue_code !== venue_code || data.event_code !== event_code || data.date !== date)) ||
        (data.city != null && data.city !== city) ||
        (data.venue_code != null && data.venue_code !== venue_code) ||
        (data.event_code != null && data.event_code !== event_code) ||
        (data.date != null && data.date !== date)) return unavailable("show_map_missing");
    if (!Number.isFinite(sampledAt) || Math.abs(Date.now() - sampledAt) > 120_000) {
      return unavailable("map_not_current");
    }
    const session = platform === "district" ? districtSession(data, session_id) : null;
    const availability = districtAvailability(session);
    const sourceRows = Array.isArray(data.rows) ? data.rows : platform === "district"
      ? districtRows(data, session) : [];
    if (sourceRows.length > 100) return json({ available: false });

    let spacerRows = 0;
    const rows = sourceRows.flatMap((row: any) => {
      if ((row?.is_spacer === true || row?.label === "-") && !row.seats?.length) {
        spacerRows++;
        return [];
      }
      if (typeof row?.label !== "string" || !row.label.trim() || !Array.isArray(row.seats) || row.seats.length > 150) return [];
      const seen = new Set();
      const seats = row.seats.flatMap((s: any) => {
        const column = physicalSeatColumn(s);
        if (typeof s?.label !== "string" || !s.label.trim() || column === null || seen.has(column) ||
            !["available", "unavailable", "unknown"].includes(s.status)) return [];
        seen.add(column);
        return [{
          label: s.label.slice(0, 20), column, ...seatAisles(s), status: s.status,
          block: typeof s.block === "string" ? s.block.slice(0, 30) : null,
          section: typeof s.section === "string" ? s.section.slice(0, 40) : null,
          price: Number.isFinite(s.price) && s.price >= 0 ? s.price : null,
        }];
      });
      if (!seats.length) return [];
      const normalized = { label: row.label.slice(0, 20), ...rowGeometry(row, spacerRows), seats };
      spacerRows = 0;
      return [normalized];
    });
    if (!rows.length) return unavailable("show_map_missing");
    return json({
      available: true,
      snapshot_at: new Date(sampledAt).toISOString(),
      screen_side: data.screen_side === "bottom" ? "bottom" : "top",
      rows,
      ...(platform === "district" ? { availability } : {}),
    });
  } catch {
    return unavailable("provider_unavailable");
  }
}

if (typeof Deno !== "undefined") Deno.serve((req) => handleSeatLayout(req, (name) => Deno.env.get(name)));
