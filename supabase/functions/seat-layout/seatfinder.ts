import { rowGeometry, seatAisles } from "./geometry.ts";

export function seatfinderLayout(
  data: any, platform: string, venue: string, session: string, date: string,
) {
  const provider = platform === "bookmyshow" ? "bms" : platform;
  const showId = [provider, venue, session, date].join("|");
  const shows = data?.data?.shows;
  if (data?.schema_version !== "1" || data?.ok !== true || !Array.isArray(shows)) return null;
  const map = shows.find((show: any) => show?.show_id === showId && show?.platform === provider)?.seat_map;
  if (map?.show_id !== showId || map?.platform !== provider || !Array.isArray(map.rows) ||
      map.rows.length > 100) return null;

  const rows = [...map.rows].filter((row) => typeof row?.label === "string" && Array.isArray(row?.seats) &&
    row.seats.length <= 150).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const zeroBased = rows.some((row) => row.seats.some((seat: any) => seat?.grid_position === 0));
  return {
    platform, session_id: session, snapshot_at: map.fetched_at,
    screen_side: map.screen_side,
    rows: rows.map((row) => ({
      label: row.label,
      ...rowGeometry(row),
      seats: row.seats.flatMap((seat: any) => {
        if (!Number.isInteger(seat?.grid_position) || seat.grid_position < 0 || typeof seat.number !== "string") return [];
        return [{
          label: seat.number, column: seat.grid_position + (zeroBased ? 1 : 0), ...seatAisles(seat),
          status: seat.status === "available" ? "available" : "unavailable",
          block: typeof seat.area_code === "string" && seat.area_code ? seat.area_code : null,
          section: seat.area_name,
          price: seat.price,
        }];
      }),
    })),
  };
}
