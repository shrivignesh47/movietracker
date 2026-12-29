import assert from 'node:assert/strict';
import test from 'node:test';
import { lowestOpenPrice, ticketPriceBands } from '../src/showtimeFilters.js';

const seat = (price, status) => ({ price, status });
const from = (seats) => lowestOpenPrice(ticketPriceBands({}, { rows: [{ seats }] }));

test('the From price is the cheapest one that still has seats', () => {
  assert.equal(from([seat(54.35, 'unavailable'), seat(183.8, 'available')]), 183.8);
  assert.equal(from([seat(54.35, 'available'), seat(183.8, 'available')]), 54.35);
  assert.equal(from([seat(54.35, 'unknown'), seat(183.8, 'available')]), 54.35);
  assert.equal(from([seat(54.35, 'unavailable'), seat(183.8, 'unavailable')]), null);
  assert.equal(lowestOpenPrice([]), undefined);
});
