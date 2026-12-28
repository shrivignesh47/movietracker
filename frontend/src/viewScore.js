import { seatMapScreenBounds, seatRowDepths } from './seatMapGeometry.js';

export const GOOD_VIEW_SCORE = 80;
const IDEAL_DEPTH = 0.62;

/** Where the best view is, measured once per hall: about 60% back, centred on the screen. */
export function hallView(rows, screenSide) {
  const { first, last } = seatMapScreenBounds(rows);
  const depths = seatRowDepths(rows, screenSide);
  return {
    depths, depth: Math.max(1, ...depths), centre: (first + last) / 2, width: Math.max(1, last - first + 1),
  };
}

/** Distance from the ideal spot: 0 is perfect. Lower is better. */
export function viewCost(hall, rowIndex, column) {
  return Math.abs(hall.depths[rowIndex] / hall.depth - IDEAL_DEPTH) + Math.abs(column - hall.centre) / hall.width;
}

export const scoreFromCost = (cost) => Math.max(10, Math.round(100 - cost * 80));

/** A seat's view out of 100, with the reason in plain words. */
export function viewScore(hall, rowIndex, column) {
  const row = hall.depths[rowIndex] / hall.depth;
  const side = Math.abs(column - hall.centre) / hall.width;
  const score = scoreFromCost(viewCost(hall, rowIndex, column));
  const quality = score >= 85 ? 'Excellent view' : score >= 65 ? 'Good view' : 'Fair view';
  const across = side <= 0.12 ? 'Centred' : side <= 0.28 ? 'Slightly to the side' : 'Far to the side';
  const back = row < 0.2 ? 'very close to the screen' : row < 0.4 ? 'close to the screen'
    : row > 0.92 ? 'far from the screen' : 'a comfortable distance from the screen';
  return { score, quality, reason: `${across}, ${back}` };
}
