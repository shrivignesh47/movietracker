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
  const rows = [];
  let spacerRows = 0;
  for (const row of map.rows) {
    if ((row?.is_spacer === true || row?.label === "-") && !row.seats?.length) {
      spacerRows++;
      continue;
    }
    if (typeof row?.label !== "string" || !row.label.trim() ||
        !Array.isArray(row.seats) || row.seats.length > 150) continue;
    const seen = new Set<number>();
    const seats = row.seats.flatMap((seat: any) => {
      const column = physicalSeatColumn(seat);
      if (typeof seat?.label !== "string" || !seat.label.trim() ||
          column === null || seen.has(column)) return [];
      seen.add(column);
      const area: any = areas.get(seat.area_id);
      return [{
        label: seat.label.slice(0, 20), column, ...seatAisles(seat),
        block: typeof seat.area_id === "string" ? seat.area_id.slice(0, 30) : null,
        status: seat.status === "available" && seat.sellable === true ? "available" : "unavailable",
        section: typeof area?.name === "string" ? area.name.slice(0, 40) : null,
        price: Number.isFinite(area?.price) && area.price >= 0 ? area.price : null,
      }];
    });
    if (!seats.length) continue;
    rows.push({ label: row.label.slice(0, 20), ...rowGeometry(row, spacerRows), seats });
    spacerRows = 0;
  }
  const count = rows.reduce((total, row) => total + row.seats.length, 0);
  if (!count || (Number.isInteger(map.counts?.total) && map.counts.total !== count)) return null;
  return {
    ...show, available: true, platform: "bookmyshow", source: "seats.movie",
    snapshot_at: new Date(sampledAt).toISOString(),
    screen_side: map.screen_side === "top" ? "top" : "bottom", rows,
  };
}
