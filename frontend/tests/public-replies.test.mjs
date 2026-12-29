import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { handleSeatLayout } from '../../supabase/functions/seat-layout/index.ts';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('website code never names the seat map supplier', async () => {
  const files = await readdir(new URL('frontend/src/', root), { recursive: true });
  for (const file of files.filter((name) => /\.jsx?$/.test(name))) {
    assert.doesNotMatch(await read('frontend/src/' + file.replaceAll('\\', '/')), /seats\.movie/i, file);
  }
});

test('a failed seat map does not tell visitors why', async () => {
  const request = new Request('https://example.test', { method: 'POST', body: JSON.stringify({
    platform: 'district', session_id: '1', city: 'coimbatore', date: '2026-12-29', venue_code: '1', event_code: '1',
  }) });
  const response = await handleSeatLayout(request, (name) => name === 'DISTRICT_SEAT_FEED_URL' ? 'https://feed.test' : undefined);
  assert.deepEqual(await response.json(), { available: false });
});

test('public listing functions do not send raw errors or status codes', async () => {
  for (const name of ['scrape-cities', 'scrape-movies', 'scrape-theaters', 'telegram-otp', 'hype-stats', 'delete-my-data']) {
    const code = await read(`supabase/functions/${name}/index.ts`);
    assert.doesNotMatch(code, /(?:error|note): (?:String\(err\?\.message \|\| err\)|err\?\.message|error\.message|`[^`]*HTTP)/, name);
  }
});
