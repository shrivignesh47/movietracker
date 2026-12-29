import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedSeatMap } from '../../supabase/functions/bookmyshow-seat-layout/share.ts';
import { FeedRefusedError, fetchSeatsMovieLayout } from '../../supabase/functions/seat-layout/seats-movie.ts';
import { loadWithDistrictFallback } from '../src/districtSeatFallback.js';
import { seatMapAge } from '../src/showtimeFilters.js';

const MINUTE = 60_000;

/** The same rules as the seat_maps table, with a clock the test controls. */
function setup() {
  const rows = new Map();
  let time = Date.parse('2026-12-29T08:00:00Z');
  let loads = 0;
  const store = {
    read: async (key) => (rows.has(key) ? { ...rows.get(key) } : null),
    claim: async (key) => {
      const row = rows.get(key);
      if (row && (time - row.tried < 15_000 || (row.fetched_at && time - Date.parse(row.fetched_at) < MINUTE))) return false;
      rows.set(key, { layout: null, fetched_at: null, ...row, tried: time, loading: true });
      return true;
    },
    save: async (key, layout) => {
      Object.assign(rows.get(key), { layout, fetched_at: new Date(time).toISOString(), loading: false });
    },
    release: async (key) => { rows.get(key).loading = false; },
  };
  return {
    store,
    later: (ms) => { time += ms; },
    loads: () => loads,
    visit: (load = async () => ({ available: true, id: loads })) => sharedSeatMap(store, 'show', () => { loads++; return load(); },
      { now: () => time, wait: () => new Promise((resolve) => setTimeout(resolve, 2)) }),
  };
}
const failing = async () => { throw new Error('refused'); };

test('ten visitors at once cost one request', async () => {
  const { visit, loads } = setup();
  const slow = () => new Promise((resolve) => setTimeout(() => resolve({ available: true, id: 'one' }), 8));
  const maps = await Promise.all(Array.from({ length: 10 }, () => visit(slow)));
  assert.equal(loads(), 1);
  assert.ok(maps.every((map) => map.id === 'one'));
});

test('a map is shared for a minute, then loaded again', async () => {
  const { visit, loads, later } = setup();
  await visit();
  later(59_000);
  await visit();
  assert.equal(loads(), 1);
  later(2_000);
  await visit();
  assert.equal(loads(), 2);
});

test('the last map is shown when loading fails, and marked once it is old', async () => {
  const { visit, later } = setup();
  await visit();
  later(90_000);
  assert.equal((await visit(failing)).stale, undefined);
  later(5 * MINUTE);
  assert.equal((await visit(failing)).stale, true);
  later(3 * 60 * MINUTE);
  assert.equal(await visit(failing), null);
});

test('a failed show is not asked for again straight away', async () => {
  const { visit, loads, later } = setup();
  assert.equal(await visit(failing), null);
  assert.equal(await visit(failing), null);
  assert.equal(loads(), 1);
  later(16_000);
  await visit();
  assert.equal(loads(), 2);
});

test('seat maps still load when sharing is broken', async () => {
  const broken = { read: async () => { throw new Error('no table'); } };
  assert.deepEqual(await sharedSeatMap(broken, 'show', async () => ({ available: true })), { available: true });
});

test('a refusal is not retried', async () => {
  let asked = 0;
  const refuse = async () => { asked++; return new Response('', { status: 429, headers: { 'retry-after': '90' } }); };
  await assert.rejects(fetchSeatsMovieLayout(new URL('https://seats.movie/api/layout/A/1'), {}, refuse),
    (error) => error instanceof FeedRefusedError && error.retryAfter === 90);
  assert.equal(asked, 1);
});

test("District's live map beats an old BookMyShow one, which is still kept as a last resort", async () => {
  const old = { data: { available: true, stale: true, rows: [{}] } };
  const live = { data: { available: true, rows: [{}] } };
  const show = { platform: 'bookmyshow', districtMatch: { platform: 'district' } };
  const load = (district) => async (listing) => (listing.platform === 'district' ? district : old);
  assert.equal((await loadWithDistrictFallback(show, load(live))).data.map_source, 'district');
  assert.equal((await loadWithDistrictFallback(show, load(null))).data.stale, true);
});

test('the age of a map is said plainly', () => {
  const now = Date.parse('2026-12-29T08:00:00Z');
  const at = (minutes) => ({ snapshot_at: new Date(now - minutes * MINUTE).toISOString() });
  assert.equal(seatMapAge(at(3), now), 'updated 3 min ago');
  assert.equal(seatMapAge(at(0), now), 'updated just now');
  assert.equal(seatMapAge(at(130), now), 'updated 2 hr ago');
});
