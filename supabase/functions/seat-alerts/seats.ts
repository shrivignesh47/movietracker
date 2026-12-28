// Same scoring as frontend/src/viewScore.js and seatRecommendations.js; a test keeps them equal.
type Seat = { label: string; column: number; status: string; block?: string | null; price?: number | null };
type Row = { label: string; gap_before?: number | boolean; seats: Seat[] };

export const GOOD_VIEW_SCORE = 80;

const aisle = (gap: unknown) => gap === true ? 1 : Number.isInteger(gap) ? Math.min(12, Math.max(0, gap as number)) : 0;
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];

export function bestSeats(rows: Row[], count: number, screenSide: string) {
  const used = rows.filter((row) => row.seats?.length);
  if (!used.length) return null;
  let position = 0;
  const positions = used.map((row, index) => {
    if (index > 0) position += 1 + aisle(row.gap_before);
    return position;
  });
  const depth = Math.max(1, position);
  const first = median(used.map(({ seats }) => Math.min(...seats.map((seat) => seat.column))));
  const last = median(used.map(({ seats }) => Math.max(...seats.map((seat) => seat.column))));
  const centre = (first + last) / 2;
  const width = Math.max(1, last - first + 1);
  let best: { row: string; seats: Seat[]; cost: number } | null = null;
  used.forEach((row, index) => {
    const fromScreen = screenSide === "bottom" ? position - positions[index] : positions[index];
    const seats = [...row.seats].sort((a, b) => a.column - b.column);
    for (let start = 0; start <= seats.length - count; start++) {
      const group = seats.slice(start, start + count);
      if (!group.every((seat, offset) => seat.status === "available" &&
        (count === 1 || (seat.block && seat.block === group[0].block)) &&
        seat.column === group[0].column + offset)) continue;
      const middle = (group[0].column + group[count - 1].column) / 2;
      const cost = Math.abs(fromScreen / depth - 0.62) + Math.abs(middle - centre) / width;
      if (!best || cost < best.cost) best = { row: row.label, seats: group, cost };
    }
  });
  const found = best as { row: string; seats: Seat[]; cost: number } | null;
  return found && { ...found, score: Math.max(10, Math.round(100 - found.cost * 80)) };
}

/** "12:10 PM" on 2026-12-29 in India, as a moment in time. */
export function showStart(date: string, time: string): Date | null {
  const match = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(time.trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const clock = hour % 12 + (match[3].toUpperCase() === "P" ? 12 : 0);
  const start = new Date(`${date}T${String(clock).padStart(2, "0")}:${match[2]}:00+05:30`);
  return Number.isFinite(start.getTime()) &&
    new Date(start.getTime() + 19_800_000).toISOString().slice(0, 10) === date ? start : null;
}
