import { hallView, viewCost } from './viewScore.js';

export function recommendSeats(rows, count, { centreOnly = false, skipFront = false, screenSide = 'top' } = {}) {
  const hall = hallView(rows, screenSide);
  let best = null;
  for (const [rowIndex, row] of rows.entries()) {
    if (skipFront && rows.length > 1 && hall.depths[rowIndex] / hall.depth < 0.25) continue;
    const seats = [...row.seats].sort((a, b) => a.column - b.column);
    for (let index = 0; index <= seats.length - count; index += 1) {
      const group = seats.slice(index, index + count);
      if (!group.every((seat, offset) => seat.status === 'available' &&
        (count === 1 || (seat.block && seat.block === group[0].block)) &&
        seat.column === group[0].column + offset)) continue;
      if (centreOnly && group.some((seat) => Math.abs(seat.column - hall.centre) > hall.width / 4)) continue;
      const score = viewCost(hall, rowIndex, (group[0].column + group.at(-1).column) / 2);
      if (!best || score < best.score) best = { rowIndex, seats: group, score };
    }
  }
  return best;
}
