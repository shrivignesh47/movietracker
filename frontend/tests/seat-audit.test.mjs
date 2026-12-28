import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchSeatsMovieLayout, normalizeSeatsMovieLayout } from '../../supabase/functions/seat-layout/seats-movie.ts';
import { recommendSeats } from '../src/seatRecommendations.js';
import { hasInterleavedSections, seatMapRows, seatMapScreenBounds } from '../src/seatMapGeometry.js';
import { bookMyShowSeatUrl, seatPricesForShow } from '../src/showtimeFilters.js';
import { theatrePreviewIdentity, theatrePreviewPath } from '../src/theatreNavigation.js';

const show = { city: 'coimbatore', event_code: 'ET00526291', date: '2026-12-21', venue_code: 'MCTC', session_id: '11718' };
const timestamp = '2026-12-21T10:00:00Z';

function fixture(seats) {
  return {
    meta: { city: show.city, date: '20261221', fetched_at: timestamp },
    data: {
      ...show, grid_source: 'bookmyshow', grid_available: true,
      areas: [{ area_id: 'a', name: 'Box A' }, { area_id: 'b', name: 'Box B' }],
      counts: { total: seats.length }, rows: [{ label: 'A', row_index: 0, seats }],
    },
  };
}

const seat = (label, section, row, column) => ({
  label, area_id: section, physical_row_index: row, physical_column: column, status: 'available', sellable: true,
});

test('a mixed provider row preserves both physical box rows and leading zeroes', () => {
  const seats = [seat('01', 'a', 0, 2), seat('01', 'b', 0, 11), seat('02', 'a', 1, 2), seat('02', 'b', 1, 11)];
  const result = normalizeSeatsMovieLayout(fixture(seats), show, Date.parse(timestamp));
  assert.deepEqual(result.rows.map(({ row_index, seats }) =>
    [row_index, seats.map(({ label, column }) => [label, column])]), [
    [0, [['01', 2], ['01', 11]]], [1, [['02', 2], ['02', 11]]],
  ]);
  assert.equal(recommendSeats(seatMapRows(result.rows), 2), null);
});

test('ambiguous layout or another session never supplies seats', () => {
  const seats = [seat('01', 'a', undefined, 2), seat('01', 'a', undefined, 11)];
  assert.equal(normalizeSeatsMovieLayout(fixture(seats), show, Date.parse(timestamp)), null);
  assert.equal(normalizeSeatsMovieLayout(fixture([seats[0]]), { ...show, session_id: 'other' }, Date.parse(timestamp)), null);
});

test('a zero-based feed shifts every row together and preserves aisle boundaries', () => {
  const fromFeed = (label, column) => ({ label, column, area_id: 'a', status: 'available', sellable: true });
  const first = [fromFeed('01', 0), fromFeed('02', 3)];
  const second = [fromFeed('01', 1), fromFeed('02', 3)];
  const payload = fixture(first);
  payload.data.rows.push({ label: 'B', row_index: 1, seats: second });
  payload.data.counts.total = first.length + second.length;
  const layout = normalizeSeatsMovieLayout(payload, show, Date.parse(timestamp));
  assert.deepEqual(layout.rows.map(({ seats }) => seats.map(({ column }) => column)), [[1, 4], [2, 4]]);
  assert.equal(layout.rows[0].seats[0].label, '01');
  assert.equal(recommendSeats(seatMapRows(layout.rows), 2), null);
});

test('a zero-based feed preserves explicit columns and rejects invalid coordinates', () => {
  const first = { ...seat('A01', 'a', 0, 5), column: 0 };
  const second = { label: 'A02', column: 6, status: 'available', sellable: true };
  const normalize = (seats) => normalizeSeatsMovieLayout(fixture(seats), show, Date.parse(timestamp));
  assert.deepEqual(normalize([first, second]).rows[0].seats.map(({ column }) => column), [5, 7]);
  assert.equal(normalize([first, { ...second, column: -1 }]), null);
  assert.equal(normalize([first, { ...second, column: 4 }]), null);
});

test('collapsed box data is rejected while split rows and same-section aisles are accepted', () => {
  const sectionRow = (sections) => ({ seats: sections.map((section, index) => ({ section, column: 2 + index * 8 })) });
  assert.equal(hasInterleavedSections([sectionRow(['Box A', 'Box B', 'Box A', 'Box B'])]), true);
  assert.equal(hasInterleavedSections([sectionRow(['Box A', 'Box B']), sectionRow(['Box A', 'Box B'])]), false);
  assert.equal(hasInterleavedSections([sectionRow(['First Class', 'First Class', 'First Class'])]), false);
});

test('an outlying row does not widen the screen and explicit aisles prevent group selection', () => {
  const row = (cols) => ({ seats: cols.map((column) => ({ column, block: 'main', status: 'available' })) });
  const rows = seatMapRows([row([1, 50]), row([3, 4, 5]), row([3, 4, 5])]);
  assert.deepEqual(seatMapScreenBounds(rows), { first: 3, last: 5 });
  const aisle = row([1, 2]);
  aisle.seats[0].aisle_after = 1;
  assert.equal(recommendSeats(seatMapRows([aisle]), 2), null);
});

test('price is resolved only from a confirmed seat value or matching show tier', () => {
  const priceFor = seatPricesForShow({ tiers: 'FIRST CLASS +3D ₹220 · BOX A ₹220 · ELITE ₹300 · ELITE ₹320' });
  assert.equal(priceFor({ section: 'FIRST CLASS' }), 220);
  assert.equal(priceFor({ section: 'BOX A' }), 220);
  assert.equal(priceFor({ section: 'ELITE' }), null);
  assert.equal(priceFor({ section: 'BOX B' }), null);
  assert.equal(priceFor({ section: 'ELITE', price: 311.5 }), 311.5);
});

test('share URL round-trips show identity and validates the booking date', () => {
  const session = {
    platform: 'bookmyshow', city: show.city, date: show.date, eventCode: show.event_code,
    venueCode: show.venue_code, sid: show.session_id,
  };
  const url = new URL(theatrePreviewPath(session, 'avengers-doomsday'), 'https://example.test');
  const restored = theatrePreviewIdentity(url.search);
  assert.deepEqual(restored, { ...session, slug: 'avengers-doomsday' });
  assert.match(bookMyShowSeatUrl(restored), /MCTC\/11718\/20261221$/);
  url.searchParams.set('date', '2026-02-31');
  assert.equal(theatrePreviewIdentity(url.search), null);
});

test('a transient upstream miss is retried once for the same full show identity', async () => {
  const fetchedAt = new Date().toISOString();
  const payload = fixture([seat('A01', 'a', 0, 1)]);
  payload.meta.fetched_at = fetchedAt;
  const requested = [];
  const layout = await fetchSeatsMovieLayout(new URL('https://seats.movie/api/layout/MCTC/11718'), show, async (url) => {
    requested.push(String(url));
    return requested.length === 1
      ? new Response('', { status: 503 })
      : Response.json(payload);
  });
  assert.equal(requested.length, 2);
  assert.equal(layout?.available, true);
  assert.equal(layout?.rows[0].seats[0].label, 'A01');
});
