import assert from 'node:assert/strict';
import test from 'node:test';
import { districtMatch, loadWithDistrictFallback } from '../src/districtSeatFallback.js';

const bms = { platform: 'bookmyshow', city: 'coimbatore', date: '2026-12-29', venueCode: 'PVBF', eventCode: 'ET1', sid: '1',
  time: '03:45 PM', language: 'English', format: 'MS INFVSN 3D' };
const district = { ...bms, platform: 'district', venueCode: '77', eventCode: 'MV1', sid: '9', time: '3:45 PM', format: 'MS INFINITY VISION 3D' };
const map = (label) => ({ data: { available: true, rows: [{ label, seats: [{}] }] } });
const missing = { data: { available: false, reason: 'show_map_missing' } };

test('the same show is matched despite each platform writing its time and format differently', () => {
  assert.equal(districtMatch(bms, [bms, district]), district);
});

test('a different date, time, language or format is never matched', () => {
  for (const change of [{ date: '2026-12-30' }, { time: '3:50 PM' }, { language: 'Tamil' }, { format: '2D' },
    { language: null }, { format: '' }, { sid: null }]) {
    assert.equal(districtMatch(bms, [bms, { ...district, ...change }]), null, JSON.stringify(change));
  }
});

test('two possible screens on either platform give no match', () => {
  assert.equal(districtMatch(bms, [bms, district, { ...district, sid: '10' }]), null);
  assert.equal(districtMatch(bms, [bms, { ...bms, sid: '2' }, district]), null);
  assert.equal(districtMatch({ ...bms, audi: 'AUDI 3' }, [bms, { ...district, audi: 'AUDI 04' }]), null);
  assert.ok(districtMatch({ ...bms, audi: 'AUDI 4' }, [bms, { ...district, audi: 'AUDI 04' }]));
  assert.deepEqual(districtMatch(bms, [bms, district, { ...district }]), district, 'a repeated listing is still one show');
});

async function run(show, replies, signal) {
  const calls = [];
  const result = await loadWithDistrictFallback(show, async (listing) => {
    calls.push(listing.platform);
    const reply = replies[listing.platform];
    if (reply instanceof Error) throw reply;
    return reply;
  }, signal).catch((error) => error);
  return { calls, result };
}
const show = { ...bms, districtMatch: district };

test('District is asked only when BookMyShow has no usable map', async () => {
  const direct = await run(show, { bookmyshow: map('B'), district: map('D') });
  assert.deepEqual(direct.calls, ['bookmyshow']);
  assert.equal(direct.result.data.map_source, undefined);
  for (const failed of [missing, { data: { available: true, rows: [] } }, new Error('timeout')]) {
    const { calls, result } = await run(show, { bookmyshow: failed, district: map('D') });
    assert.deepEqual(calls, ['bookmyshow', 'district']);
    assert.equal(result.data.rows[0].label, 'D');
    assert.equal(result.data.map_source, 'district');
  }
});

test('without a District map, the BookMyShow result is reported unchanged', async () => {
  const error = new Error('timeout');
  assert.equal((await run(show, { bookmyshow: missing, district: missing })).result, missing);
  assert.equal((await run(show, { bookmyshow: missing, district: error })).result, missing);
  assert.equal((await run(show, { bookmyshow: error, district: missing })).result, error);
  assert.deepEqual(await run(bms, { bookmyshow: missing }), { calls: ['bookmyshow'], result: missing });
  assert.deepEqual((await run(show, { bookmyshow: missing, district: map('D') }, AbortSignal.abort())).calls, ['bookmyshow']);
  assert.deepEqual((await run(district, { district: missing })).calls, ['district']);
});

test('a shared link looks up its District listing only when needed', async () => {
  let lookups = 0;
  const shared = { ...bms, findDistrictMatch: async () => { lookups++; return district; } };
  await run(shared, { bookmyshow: map('B') });
  assert.equal(lookups, 0);
  assert.equal((await run(shared, { bookmyshow: missing, district: map('D') })).result.data.map_source, 'district');
  assert.equal(lookups, 1);
});
