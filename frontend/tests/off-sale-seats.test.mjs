import assert from 'node:assert/strict';
import test from 'node:test';
import { closeOffSaleSeats, mappedSeatCounts } from '../src/showtimeFilters.js';

const seat = (section, price, status = 'available') => ({ section, price, status });
const free = (show, ...seats) => mappedSeatCounts(
  closeOffSaleSeats({ platform: 'bookmyshow', ...show }, { rows: [{ label: 'A', seats }] }).rows[0].seats).available;

test('a housefull show stays housefull when an unsold section is drawn as free', () => {
  // Karpagam Theatres, 3:00 PM: rows W and X are SECOND CLASS, which BookMyShow does not sell.
  const tiers = 'BOX A ₹190 · BOX B ₹190 · BALCONY ₹190 · FIRST CLASS ₹150';
  assert.equal(free({ tiers }, seat('FIRST CLASS', 150, 'unavailable'), seat('SECOND CLASS', null), seat('SECOND CLASS', null)), 0);
  assert.equal(free({ tiers }, seat('FIRST CLASS', 150), seat('SECOND CLASS', null)), 1);
});

test('a priced section stays open even when its name differs from the ticket types', () => {
  assert.equal(free({ tiers: 'XLSLIDER ₹202 · BUDGET ₹59' }, seat('SLIDER', 202.49), seat('BUDGET', 59.43)), 2);
});

test('a listed section stays open when the map has no price for it', () => {
  assert.equal(free({ tiers: 'GOLD ₹130 · First Class +3D ₹90' }, seat('GOLD', 130), seat('FIRST CLASS', null)), 2);
});

test('nothing is closed without enough evidence', () => {
  assert.equal(free({ tiers: '' }, seat('GOLD', 130), seat('SILVER', null)), 2, 'no ticket types known');
  assert.equal(free({ tiers: 'GOLD ₹130' }, seat('A', null), seat('B', null)), 2, 'map has no prices at all');
  assert.equal(free({ tiers: 'GOLD ₹130' }, seat('GOLD', 130), seat(null, null)), 2, 'seat has no section name');
  assert.equal(free({ platform: 'district', tiers: 'GOLD ₹130' }, seat('GOLD', 130), seat('SILVER', null)), 2, 'District reports its own seats');
});
