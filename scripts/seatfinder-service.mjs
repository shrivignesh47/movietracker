import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { seatfinderLayout } from '../supabase/functions/seat-layout/seatfinder.ts';
import { layoutUrl, normalizeSeatsMovieLayout, seatsMovieLayoutUrl } from '../supabase/functions/seat-layout/seats-movie.ts';

const run = promisify(execFile);
const runner = fileURLToPath(new URL(process.platform === 'win32'
  ? '../.venv-seatfinder/Scripts/python.exe' : '../.venv-seatfinder/bin/python', import.meta.url));
const script = fileURLToPath(new URL('./seatfinder-district.py', import.meta.url));
const port = 5176;
let pending = false;

async function readRequest(req) {
  let body = '';
  for await (const part of req) {
    body += part;
    if (body.length > 4096) throw new Error('Request too large');
  }
  return JSON.parse(body);
}

createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/health') {
    return reply(200, { running: true, platforms: ['district', 'bookmyshow'] });
  }
  if (req.method !== 'POST' || req.url !== '/seat-layout') return reply(404, { available: false });
  let input;
  try { input = await readRequest(req); } catch { return reply(400, { available: false }); }
  const { platform, city, date, venue_code: venue, session_id: session, movie_title: movie, event_code: event } = input ?? {};
  const bms = platform === 'bookmyshow';
  if ((!bms && platform !== 'district') || typeof city !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(city) ||
      typeof venue !== 'string' || !(bms ? /^[A-Z0-9]{1,16}$/ : /^\d{1,20}$/).test(venue) ||
      typeof session !== 'string' || !/^\d{1,20}$/.test(session) ||
      typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      (!bms && (typeof movie !== 'string' || !movie.trim() || movie.length > 160)) ||
      typeof event !== 'string' || !(bms ? /^ET\d{1,20}$/ : /^MV\d{1,20}$/i).test(event)) return reply(400, { available: false });
  if (pending) return reply(429, { available: false, reason: 'busy' });
  pending = true;
  try {
    if (bms) {
      const show = { city, date, venue_code: venue, session_id: session, event_code: event };
      const response = await fetch(layoutUrl(seatsMovieLayoutUrl, show), {
        redirect: 'error', signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return reply(200, { available: false, reason: 'upstream_unavailable' });
      return reply(200, normalizeSeatsMovieLayout(await response.json(), show) ??
        { available: false, reason: 'show_map_missing' });
    }
    const env = { ...process.env };
    delete env.SEATFINDER_DISTRICT_COOKIE;
    const args = [script, city, date, movie, event.slice(2), venue, session];
    const { stdout } = await run(runner, args,
    { env, timeout: 22000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    const layout = seatfinderLayout(JSON.parse(stdout), platform, venue, session, date);
    const sampled = Date.parse(layout?.snapshot_at);
    if (!layout?.rows.length || !Number.isFinite(sampled) || Math.abs(Date.now() - sampled) > 120000) {
      return reply(200, { available: false, reason: 'show_map_missing' });
    }
    return reply(200, { ...layout, available: true });
  } catch (error) {
    const reason = error.code === 6 ? 'upstream_auth_required' :
      error.code === 'ENOENT' ? 'runner_missing' : 'upstream_unavailable';
    return reply(200, { available: false, reason });
  } finally {
    pending = false;
  }
}).listen(port, '127.0.0.1', () => console.log('Seatfinder service listening on http://127.0.0.1:' + port));
