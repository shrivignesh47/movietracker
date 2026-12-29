import assert from 'node:assert/strict';
import test from 'node:test';
import { theatreSeats, theatreSightline, theatreWidth } from '../src/theatrePreview.js';

// Karpagam Grandplex Screen 4: seats 1-9, a two-seat aisle, then 10-18.
const row = (label) => ({
  label, seats: Array.from({ length: 18 }, (_, i) => ({ column: i < 9 ? i + 1 : i + 3, label: label + (i + 1), status: 'available' })),
});
const rows = ['B', 'C', 'D', 'E'].map(row);
const hall = (side) => Object.fromEntries(theatreSeats(rows, side).map((seat) => [seat.label, seat]));

test('with the screen at the bottom of the map, higher seat numbers are on your left', () => {
  const seats = hall('bottom');
  // The camera looks along -z, so a smaller x is further left.
  assert.ok(seats.C11.x < seats.C10.x, 'C11 is left of C10');
  assert.ok(seats.C9.x > seats.C10.x, 'the aisle and C9 are right of C10');
  assert.equal(seats.D10.x, seats.C10.x);
  assert.ok(seats.D10.z < seats.C10.z, 'D10 is in front of C10');
  assert.ok(Math.abs((seats.C9.x - seats.C10.x) / (seats.C10.x - seats.C11.x) - 3) < 1e-9, 'the aisle is two seats wide');
});

test('with the screen at the top of the map, seats keep the map order', () => {
  const seats = hall('top');
  assert.ok(seats.C11.x > seats.C10.x);
  assert.ok(seats.B10.z < seats.C10.z, 'the top row is nearest the screen');
});

test('turning the hall round does not change how good a seat is', () => {
  const { screenWidth } = theatreWidth(rows);
  const seat = hall('bottom').C16;
  assert.deepEqual(theatreSightline(seat, screenWidth), theatreSightline({ ...seat, x: -seat.x }, screenWidth));
});
