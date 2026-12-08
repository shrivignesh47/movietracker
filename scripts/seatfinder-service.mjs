import { createServer } from 'node:http';
import { handleSeatLayout } from '../supabase/functions/seat-layout/index.ts';
import { handleTheaters } from '../supabase/functions/scrape-theaters/index.ts';
import { layoutUrl, normalizeSeatsMovieLayout, seatsMovieLayoutUrl } from '../supabase/functions/seat-layout/seats-movie.ts';
import { bmsDoTransLayout } from '../supabase/functions/seat-layout/do-trans.ts';

const port = 5176;
let activeBookMyShowChecks = 0;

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
  if (req.method !== 'POST' || !['/seat-layout', '/scrape-theaters'].includes(req.url)) return reply(404, { available: false });
  let input;
  try { input = await readRequest(req); } catch { return reply(400, { available: false }); }
  if (input?.platform === 'district' || req.url === '/scrape-theaters') {
    const request = new Request('http://127.0.0.1:' + port + req.url, { method: 'POST', body: JSON.stringify(input) });
    const response = req.url === '/scrape-theaters'
      ? await handleTheaters(request)
      : await handleSeatLayout(request, (name) => process.env[name]);
    return reply(response.status, await response.json());
  }
  const { platform, city, date, venue_code: venue, session_id: session, event_code: event } = input ?? {};
  if (platform !== 'bookmyshow' || typeof city !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(city) ||
      typeof venue !== 'string' || !/^[A-Z0-9]{1,16}$/.test(venue) ||
      typeof session !== 'string' || !/^\d{1,20}$/.test(session) ||
      typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof event !== 'string' || !/^ET\d{1,20}$/.test(event)) return reply(400, { available: false });
  if (activeBookMyShowChecks >= 4) return reply(429, { available: false, reason: 'busy' });
  activeBookMyShowChecks++;
  try {
    const show = { city, date, venue_code: venue, session_id: session, event_code: event };
    let feedReason = 'upstream_unavailable';
    try {
      const response = await fetch(layoutUrl(seatsMovieLayoutUrl, show), {
        redirect: 'error', signal: AbortSignal.timeout(6000),
      });
      if (response.ok) {
        const normalized = normalizeSeatsMovieLayout(await response.json(), show);
        if (normalized) return reply(200, normalized);
        feedReason = 'show_map_missing';
      }
    } catch { /* seats.movie unreachable — the doTrans layout below still works */ }
    // seats.movie has no map for this show: read the layout from BookMyShow directly.
    const direct = await bmsDoTransLayout(show, (name) => process.env[name]);
    return reply(200, direct ?? { available: false, reason: feedReason });
  } catch {
    return reply(200, { available: false, reason: 'upstream_unavailable' });
  } finally {
    activeBookMyShowChecks--;
  }
}).listen(port, '127.0.0.1', () => console.log('Seatfinder service listening on http://127.0.0.1:' + port));
