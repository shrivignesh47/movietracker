import assert from 'node:assert/strict';
import test from 'node:test';
import { THEATRE_SCREEN_Z, theatreSeats, theatreWidth } from '../src/theatrePreview.js';

const EYE = 1.1;
const hall = (rows, columns) => Array.from({ length: rows }, (_, index) => ({
  label: `R${index + 1}`,
  seats: Array.from({ length: columns }, (_, column) => ({ column: column + 1, label: String(column + 1), status: 'available' })),
}));

test('each row sits 30 cm above the one in front', () => {
  const seats = theatreSeats(hall(16, 28), 'top');
  const heights = [...new Set(seats.map(({ y }) => Number(y.toFixed(2))))];
  assert.equal(heights[0], 0);
  assert.equal(heights[1], 0.3);
  assert.equal(heights.at(-1), 4.5);
});

test('the front row keeps its distance from a wide screen', () => {
  const rows = hall(16, 28);
  const distance = Math.min(...theatreSeats(rows, 'top').map(({ z }) => z)) - THEATRE_SCREEN_Z;
  assert.ok(Math.abs(distance / theatreWidth(rows).screenWidth - 0.45) < 0.001);
});

test('the back row never looks down over the top of the screen', () => {
  for (const [rows, columns] of [[16, 28], [40, 30], [35, 12], [3, 6]]) {
    const plan = hall(rows, columns);
    const top = theatreWidth(plan).screenWidth * 402 / 960 + 1.15;
    const highest = Math.max(...theatreSeats(plan, 'top').map(({ y }) => y)) + EYE;
    assert.ok(highest <= Math.max(top, 3.2), `${rows}x${columns}: ${highest} above ${top}`);
  }
});
