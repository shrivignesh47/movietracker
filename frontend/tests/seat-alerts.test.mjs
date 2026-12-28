import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { seatMapRows } from '../src/seatMapGeometry.js';
import { recommendSeats } from '../src/seatRecommendations.js';
import { scoreFromCost } from '../src/viewScore.js';

registerHooks({
  resolve: (specifier, context, next) => specifier === 'https://esm.sh/@supabase/supabase-js@2'
    ? { url: 'data:text/javascript,export const createClient = () => globalThis.fakeDb;', shortCircuit: true }
    : next(specifier, context),
});
const env = {
  SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', TELEGRAM_BOT_TOKEN: 'bot',
  CRON_SECRET: 'cron', SITE_URL: 'https://site.test',
};
let handler;
globalThis.Deno = { env: { get: (key) => env[key] }, serve: (value) => { handler = value; } };
await import('../../supabase/functions/seat-alerts/index.ts');
const { bestSeats, showStart } = await import('../../supabase/functions/seat-alerts/seats.ts');

const hall = (free) => Array.from({ length: 10 }, (_, row) => ({
  label: String.fromCharCode(65 + row), gap_before: row === 4 || (row === 7 && 2),
  seats: Array.from({ length: 14 }, (_, seat) => ({
    label: String(seat + 1), column: seat + 1 + (seat > 6 ? 2 : 0), block: seat > 6 ? 'R' : 'L', price: 200,
    status: free(row, seat) ? 'available' : 'unavailable',
  })),
}));

test('the server scores seats exactly as the website does', () => {
  let state = 7;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 300; run++) {
    const chance = random();
    const rows = hall(() => random() < chance);
    for (const side of ['top', 'bottom']) {
      for (const count of [1, 2, 3, 6]) {
        const web = recommendSeats(seatMapRows(rows), count, { screenSide: side });
        const server = bestSeats(rows, count, side);
        assert.equal(Boolean(server), Boolean(web));
        if (!web) continue;
        assert.deepEqual(server.seats.map(({ label }) => label), web.seats.map(({ label }) => label));
        assert.equal(server.score, scoreFromCost(web.score));
      }
    }
  }
});

test('show times are read as India time and bad ones are refused', () => {
  assert.equal(showStart('2026-12-29', '12:10 PM').toISOString(), '2026-12-29T06:40:00.000Z');
  assert.equal(showStart('2026-12-29', '12:05 AM').toISOString(), '2026-12-28T18:35:00.000Z');
  for (const [date, time] of [['2026-02-31', '1:00 PM'], ['2026-12-29', '13:00 PM'], ['x', '1:00 PM'], ['2026-12-29', '']]) {
    assert.equal(showStart(date, time), null);
  }
});

let alerts, rows, telegram, sent, maps, created, link, limit;
test.beforeEach(() => {
  alerts = []; rows = hall(() => true); telegram = { ok: true }; sent = []; maps = 0; created = []; link = 111; limit = false;
  globalThis.fakeDb = {
    auth: { getUser: async (token) => ({ data: { user: token === 'alice' ? { id: 'alice' } : null } }) },
    rpc: async (name, args) => {
      if (name === 'create_seat_alert') { created.push(args); return { data: limit ? null : 5, error: null }; }
      return { data: alerts.filter(({ status }) => status === 'watching').map((alert) => ({ ...alert })), error: null };
    },
    from: (table) => {
      const filters = {};
      let values;
      const query = {
        select: () => query,
        update: (value) => { values = value; return query; },
        eq: (key, value) => { filters[key] = value; return query; },
        maybeSingle: async () => ({ data: link ? { telegram_chat_id: link } : null, error: null }),
        then: (resolve) => {
          const hit = table === 'seat_alerts' && alerts.find(({ id, status }) => id === filters.id && status === filters.status);
          if (hit) Object.assign(hit, values);
          resolve({ data: hit ? [{ id: hit.id }] : [], error: null });
        },
      };
      return query;
    },
  };
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/seat-layout')) {
      maps++;
      return Response.json(rows ? { available: true, screen_side: 'top', rows } : { available: false });
    }
    sent.push(JSON.parse(options.body));
    if (telegram === 'timeout') throw new Error('timeout');
    return Response.json(telegram);
  };
});

const watch = (id, extra) => alerts.push({
  id, user_id: 'alice', session_id: 's1', venue_code: 'v1', city: 'coimbatore', event_code: 'MV123', district_context: {},
  show_date: '2026-12-29', show_time: '10:00 PM', movie_title: 'Film', theatre_name: 'Hall', seats: 2, status: 'watching', attempts: 0, ...extra,
});
const call = (body, headers) => handler(new Request('http://fn.test', { method: 'POST', body: JSON.stringify(body), headers }));
const scan = () => call({}, { 'x-cron-secret': 'cron' });

test('good seats send one message, once, with one map read per show', async () => {
  watch(1); watch(2, { seats: 3 });
  assert.deepEqual(await (await scan()).json(), { ok: true, checked: 2, shows: 1, sent: 2, failed: 0 });
  assert.equal(maps, 1);
  assert.match(sent[0].text, /Good seats just opened[\s\S]*view \d+\/100 · ₹400/);
  assert.match(sent[0].text, /https:\/\/site\.test\/movies\/district\/MV123\?city_code=coimbatore&date=2026-12-29/);
  await scan();
  assert.equal(sent.length, 2);
});

test('poor seats and unreadable maps stay quiet and keep watching', async () => {
  watch(1);
  rows = hall((row) => row === 0);
  await scan();
  rows = null;
  await scan();
  assert.equal(sent.length, 0);
  assert.equal(alerts[0].status, 'watching');
});

test('an unclear delivery is never repeated; a rate limit is retried; a refusal stops', async () => {
  for (const [answer, status] of [['timeout', 'uncertain'], [{ ok: false, error_code: 429 }, 'watching'], [{ ok: false, error_code: 403 }, 'failed']]) {
    alerts = []; watch(1); telegram = answer;
    await scan();
    assert.equal(alerts[0].status, status);
  }
});

const later = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const input = {
  action: 'create', session_id: 's1', city: 'coimbatore', date: later, venue_code: 'v1', event_code: 'MV123', show_time: '7:00 PM',
  movie_title: 'Film', theatre_name: 'Hall', seats: 2, user_id: 'mallory',
  district_context: { cinemaId: 12, providerId: 3, moviecode: 'abc', movieFormatCode: 'def', screenFormat: '2D', freeSeating: false, extra: 'x' },
};
const alice = { Authorization: 'Bearer alice' };

test('creating needs a signed-in person with Telegram, and a real future show', async () => {
  assert.equal((await call(input)).status, 401);
  assert.equal((await call({}, { 'x-cron-secret': 'wrong' })).status, 400);
  assert.equal((await call({ ...input, seats: 7 }, alice)).status, 400);
  assert.equal((await call({ ...input, date: '2020-01-01' }, alice)).status, 409);
  link = null;
  assert.equal((await (await call(input, alice)).json()).code, 'telegram');
  link = 111; limit = true;
  assert.equal((await (await call(input, alice)).json()).code, 'limit');
  limit = false; created = [];
  assert.equal((await call(input, alice)).status, 200);
  assert.equal(created[0].p_user, 'alice');
  assert.equal('extra' in created[0].p_alert.district_context, false);
});
