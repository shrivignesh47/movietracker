import { physicalRowPositions, seatMapScreenBounds } from './seatMapGeometry.js';

export function recommendSeats(rows, count, { centreOnly = false, skipFront = false, screenSide = 'top' } = {}) {
  const { first, last } = seatMapScreenBounds(rows);
  const width = Math.max(1, last - first + 1);
  const centre = (last + first) / 2;
  const positions = physicalRowPositions(rows);
  const depth = positions.at(-1) ?? 0;
  let best = null;
  for (const [rowIndex, row] of rows.entries()) {
    const depthIndex = screenSide === 'bottom' ? depth - positions[rowIndex] : positions[rowIndex];
    const rowPosition = depthIndex / Math.max(1, depth);
    if (skipFront && rows.length > 1 && rowPosition < 0.25) continue;
    const seats = [...row.seats].sort((a, b) => a.column - b.column);
    for (let index = 0; index <= seats.length - count; index += 1) {
      const group = seats.slice(index, index + count);
      if (!group.every((seat, offset) => seat.status === 'available' &&
        (count === 1 || (seat.block && seat.block === group[0].block)) &&
        seat.column === group[0].column + offset)) continue;
      const midpoint = (group[0].column + group.at(-1).column) / 2;
      if (centreOnly && group.some((seat) => Math.abs(seat.column - centre) > width / 4)) continue;
      const score = Math.abs(rowPosition - 0.62) + Math.abs(midpoint - centre) / width;
      if (!best || score < best.score) best = { rowIndex, seats: group, score };
    }
  }
  return best;
}
