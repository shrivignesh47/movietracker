import { physicalSeatColumn, rowGeometry, seatAisles } from "./geometry.ts";

export const seatsMovieLayoutUrl = "https://seats.movie/api/layout";

type Show = { city: string; date: string; venue_code: string; session_id: string; event_code: string };

export function layoutUrl(base: string, show: Show) {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid layout feed URL");
  url.pathname = url.pathname.replace(/\/$/, "") + "/" +
    [show.venue_code, show.session_id].map(encodeURIComponent).join("/");
  url.searchParams.set("city", show.city);
  url.searchParams.set("date", show.date.replaceAll("-", ""));
  return url;
}

export function normalizeSeatsMovieLayout(payload: any, show: Show, now = Date.now()) {
  const { meta, data: map } = payload ?? {};
  if (meta?.city !== show.city || meta?.date !== show.date.replaceAll("-", "") ||
      map?.venue_code !== show.venue_code || String(map?.session_id) !== show.session_id ||
      map?.event_code !== show.event_code || map?.grid_source !== "bookmyshow" ||
      map?.grid_available !== true || !Array.isArray(map.rows) || map.rows.length > 100) return null;
  const sampledAt = Date.parse(meta.fetched_at);
  if (!Number.isFinite(sampledAt) || Math.abs(now - sampledAt) > 120_000) return null;

  const areas = new Map(Array.isArray(map.areas)
    ? map.areas.map((area: any) => [area?.area_id, area]) : []);
  // This feed numbers its plain `column` grid from zero. Shift the entire
  // grid together when zero appears, including rows that start after column 0.
  // Explicit physical coordinates keep their precedence.
  const columnOffset = map.rows.some((row: any) => Array.isArray(row?.seats) &&
    row.seats.some((seat: any) => seat?.column === 0)) ? 1 : 0;
  const rows = [];
  let spacerRows = 0;
  for (const row of map.rows) {
    if ((row?.is_spacer === true || row?.label === "-") && !row.seats?.length) {
      spacerRows++;
      continue;
    }
    if (typeof row?.label !== "string" || !row.label.trim() ||
        !Array.isArray(row.seats) || row.seats.length > 150) continue;
    const physicalRows = new Map<number | null, any[]>();
    const seen = new Set<string>();
    const labels = new Set<string>();
    const geometry = rowGeometry(row, spacerRows);
    let unspecifiedCount = 0;
    const seats = row.seats.flatMap((seat: any) => {
      const column = physicalSeatColumn(seat, columnOffset);
      if (typeof seat?.label !== "string" || !seat.label.trim() || column === null) return [];
      const explicitIndex = [seat.physical_row_index, seat.grid_row_index].find(
        (value) => Number.isInteger(value) && value >= 0 && value <= 300,
      );
      if (explicitIndex == null) unspecifiedCount++;
      const index = explicitIndex ?? geometry.row_index;
      const coordinate = JSON.stringify([index, column]);
      const identity = seat.label.trim().replace(/^0+(?=\d)/, "").toUpperCase();
      const label = JSON.stringify([index, seat.area_id ?? null, identity]);
      // A repeated seat within the same section and physical row is ambiguous.
      // Reject the map rather than spreading it sideways or dropping seats.
      if (seen.has(coordinate) || labels.has(label)) return [null];
      seen.add(coordinate);
      labels.add(label);
      const area: any = areas.get(seat.area_id);
      const normalized = {
        label: seat.label.slice(0, 20), column, ...seatAisles(seat),
        block: typeof seat.area_id === "string" ? seat.area_id.slice(0, 30) : null,
        status: seat.status === "available" && seat.sellable === true ? "available" : "unavailable",
        section: typeof area?.name === "string" ? area.name.slice(0, 40) : null,
        price: Number.isFinite(area?.price) && area.price >= 0 ? area.price : null,
      };
      if (!physicalRows.has(index)) physicalRows.set(index, []);
      physicalRows.get(index)!.push(normalized);
      return [normalized];
    });
    if (seats.includes(null) || seats.length !== row.seats.length ||
        (physicalRows.size > 1 && unspecifiedCount > 0)) return null;
    let gap_before = geometry.gap_before;
    for (const [row_index, physicalSeats] of [...physicalRows].sort(([a], [b]) => (a ?? 0) - (b ?? 0))) {
      rows.push({ label: row.label.slice(0, 20), gap_before, row_index, seats: physicalSeats });
      gap_before = 0;
      spacerRows = 0;
    }
  }
  const count = rows.reduce((total, row) => total + row.seats.length, 0);
  if (!count || (Number.isInteger(map.counts?.total) && map.counts.total !== count)) return null;
  return {
    ...show, available: true, platform: "bookmyshow", source: "seats.movie",
    snapshot_at: new Date(sampledAt).toISOString(),
    screen_side: map.screen_side === "top" ? "top" : "bottom", rows,
  };
}

/** The feed asked us to slow down; asking again straight away only makes it worse. */
export class FeedRefusedError extends Error {
  retryAfter: number;
  constructor(status: number, retryAfter: number) {
    super(`Seat map feed refused the request (${status})`);
    this.retryAfter = retryAfter;
  }
}

/**
 * Fetch a live layout with one bounded retry. The upstream can respond before
 * its per-show snapshot is warm; a single retry avoids turning that transient
 * miss into a dead-end 3D view while keeping the request bounded.
 */
export async function fetchSeatsMovieLayout(url: URL, show: Show, fetcher = fetch) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let refused: FeedRefusedError | undefined;
    try {
      const reply = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(6500) });
      if (reply.ok) {
        const layout = normalizeSeatsMovieLayout(await reply.json(), show);
        if (layout) return layout;
      } else {
        console.warn("Seat map feed answered", reply.status);
        if (reply.status === 429 || reply.status === 403) {
          refused = new FeedRefusedError(reply.status, Number(reply.headers.get("retry-after")) || 60);
        }
      }
    } catch {
      // Retry one upstream timeout or transient error, then fail closed.
    }
    if (refused) throw refused;
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}
