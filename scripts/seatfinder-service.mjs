import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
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

// ============================================================
// Seat-block watcher (Doomsday auto-block): polls the FIRST
// show of the configured date/theatre, checks the exact row +
// seat numbers, and the moment they are all free it sends the
// Telegram alert with the direct BMS seat-selection link so the
// user can tap in and pay before anyone else.
// ============================================================
const seatBlockFile = new URL('./.seat-block.json', import.meta.url);
let blockConfig = null;
let blockTimer = null;
let cycleBusy = false;
let blockStatus = { state: 'idle', note: 'No seat-block config armed', lastCheck: null, firedAt: null, link: null };
let blockPendingMessage = null; // set after a fire when Telegram has no chat id yet

async function loadEnvFile() {
  try {
    const text = await readFile(new URL('../.env', import.meta.url), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && m[2] && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
    }
  } catch { /* no .env — secrets may already be in the environment */ }
}

const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const theaterMatches = (a, b) => { const x = normName(a), y = normName(b); return x && y && (x.includes(y) || y.includes(x)); };
// "H-L" / "H,I,J" -> ['H','I','J','K','L']
function expandRows(text) {
  const out = [];
  for (const raw of String(text || '').split(/[,;\s]+/)) {
    if (!raw) continue;
    const range = /^([A-Za-z])-([A-Za-z])$/.exec(raw);
    if (range) {
      const a = range[1].toUpperCase().charCodeAt(0), b = range[2].toUpperCase().charCodeAt(0);
      for (let c = Math.min(a, b); c <= Math.max(a, b); c++) out.push(String.fromCharCode(c));
    } else if (/^[A-Za-z]{1,3}$/.test(raw)) out.push(raw.toUpperCase());
  }
  return [...new Set(out)].slice(0, 30);
}
function timeMinutes(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 24 * 60;
  let h = Number(m[1]) % 12;
  if (/pm/i.test(m[3])) h += 12;
  return h * 60 + Number(m[2]);
}

async function sendTelegram(chatId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return 'TELEGRAM_BOT_TOKEN not configured';
  let id = chatId;
  if (!id) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=5`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      for (let i = (j.result || []).length - 1; i >= 0; i--) {
        const c = j.result[i].message?.chat || j.result[i].my_chat_member?.chat;
        if (c?.id) { id = c.id; break; }
      }
    } catch { /* fall through */ }
  }
  if (!id) return 'no Telegram chat id (open the alert and connect Telegram)';
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: id, text, disable_web_page_preview: false }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return `telegram HTTP ${r.status}`;
    return null;
  } catch (err) { return `telegram error: ${err.message || err}`; }
}

async function seatBlockCycle() {
  const cfg = blockConfig;
  if (!cfg || cycleBusy) return;
  cycleBusy = true;
  blockStatus.lastCheck = new Date().toISOString();
  try {
    if (blockStatus.state === 'fired') {
      // Already fired — only keep trying to deliver until a chat id exists.
      if (blockPendingMessage) {
        const err = await sendTelegram(cfg.chat_id, blockPendingMessage);
        if (!err) {
          blockPendingMessage = null;
          blockStatus.note = 'FIRED — Telegram delivered with the payment link';
          blockConfig = null;
          if (blockTimer) { clearInterval(blockTimer); blockTimer = null; }
          try { await writeFile(seatBlockFile, ''); } catch { /* ignore */ }
        } else {
          blockStatus.note = `FIRED — Telegram pending: ${err}`;
        }
      }
      return;
    }
    const events = (cfg.events && cfg.events.length ? cfg.events : [cfg.event_code || 'ET00439706']);
    const candidates = [];
    let theaters = [];
    for (const evt of events) {
      const resp = await fetch(`http://127.0.0.1:${port}/scrape-theaters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source: 'bookmyshow', movie_id: evt, city_code: cfg.city_code,
          date: cfg.date, slug: cfg.slug, language: cfg.language || null,
        }),
        signal: AbortSignal.timeout(45000),
      });
      const payload = await resp.json();
      theaters = Array.isArray(payload?.theaters) ? payload.theaters : [];
      for (const t of theaters) {
        const name = t.name || t.theater_name || t.title || '';
        if (cfg.theater && !theaterMatches(name, cfg.theater)) continue;
        for (const s of (Array.isArray(t.sessions) ? t.sessions : [])) {
          if (s.date && s.date !== cfg.date) continue; // date-fallback can leak other dates
          if (cfg.language && s.language && !String(s.language).toLowerCase().includes(cfg.language.toLowerCase())) continue;
          if (cfg.audi && s.audi && !String(s.audi).toUpperCase().includes(cfg.audi)) continue;
          candidates.push({ ...s, theater: name, evt });
        }
      }
      if (candidates.length) break; // one event variant with matches is enough
    }
    if (!candidates.length) {
      blockStatus.note = theaters.length
        ? (cfg.theater ? `Theatre "${cfg.theater}" not listed for ${cfg.date} yet — waiting for BMS` : `No sessions on ${cfg.date} yet — waiting for BMS to open`)
        : `Show not listed yet for ${cfg.date} — waiting for BMS to open`;
      return;
    }
    candidates.sort((a, b) => timeMinutes(a.time) - timeMinutes(b.time));
    const first = candidates[0];
    const evt = first.eventCode || first.evt || events[0];
    const layoutResp = await fetch(`http://127.0.0.1:${port}/seat-layout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        platform: 'bookmyshow', session_id: String(first.sid), city: cfg.city_code,
        date: first.date || cfg.date, venue_code: first.venueCode,
        event_code: evt,
      }),
      signal: AbortSignal.timeout(30000),
    });
    const layout = await layoutResp.json();
    if (!layout?.available || !Array.isArray(layout.rows) || !layout.rows.length) {
      blockStatus.note = `First show ${first.time} @ ${first.theater} — seat map not readable (${layout?.reason || 'no rows'})`;
      return;
    }
    const want = cfg.seats.map(String);
    const anyMatch = /^any(\d{1,2})$/i.exec(want[0] || '');
    const allowedRows = Array.isArray(cfg.rows) && cfg.rows.length ? cfg.rows : null;
    let fireRow = null, fireLabels = null;
    if (anyMatch) {
      // "any5" -> first contiguous run of N free seats, preferring middle rows H-L depth + centre.
      const need = Number(anyMatch[1]) || 5;
      const nRows = layout.rows.length;
      let best = null, bestScore = -Infinity;
      for (let ri = 0; ri < nRows; ri++) {
        const r = layout.rows[ri];
        const label = String(r.label).trim().toUpperCase();
        if (allowedRows && !allowedRows.includes(label)) continue;
        const sorted = [...r.seats].filter((s) => s.status === 'available').sort((a, b) => a.column - b.column);
        const runs = [];
        let run = [];
        for (const s of sorted) {
          if (run.length && s.column === run[run.length - 1].column + 1) run.push(s);
          else { if (run.length >= need) runs.push(run); run = [s]; }
        }
        if (run.length >= need) runs.push(run);
        for (const complete of runs) {
          const mid = Math.floor((complete.length - need) / 2);
          const slice = complete.slice(mid, mid + need);
          const maxCol = Math.max(...r.seats.map((s) => s.column));
          const depth = Math.abs(ri / Math.max(1, nRows - 1) - 0.55);
          const ctr = Math.abs((slice[0].column + slice[need - 1].column) / 2 - (maxCol + 1) / 2);
          const score = -depth * 12 - ctr;
          if (score > bestScore) { bestScore = score; best = { row: r, slice }; }
        }
      }
      if (!best) {
        let freeCount = 0;
        for (const r of layout.rows) {
          const label = String(r.label).trim().toUpperCase();
          if (allowedRows && !allowedRows.includes(label)) continue;
          for (const s of r.seats) if (s.status === 'available') freeCount++;
        }
        blockStatus.note = allowedRows
          ? `Rows ${allowedRows.join(',')}: no ${need} contiguous free (${freeCount} scattered free) - holders dropping, rechecking`
          : `No ${need} contiguous free (${freeCount} scattered free) - rechecking`;
        return;
      }
      fireRow = best.row;
      fireLabels = best.slice.map((s) => String(s.label));
    } else {
      const row = layout.rows.find((r) => String(r.label).trim().toUpperCase() === cfg.row.toUpperCase());
      if (!row) {
        blockStatus.note = `Row ${cfg.row} not in map (rows: ${layout.rows.map((r) => r.label).join(',')})`;
        return;
      }
      const free = [], taken = [];
      for (const num of want) {
        const seat = row.seats.find((s) => String(s.label) === num);
        if (!seat) taken.push(`${num}x`);
        else if (seat.status === 'available') free.push(num);
        else taken.push(num);
      }
      if (taken.length) {
        blockStatus.note = `Row ${cfg.row}: want ${want.join(',')} - free ${free.join(',') || 'none'} - taken ${taken.join(',')}`;
        return;
      }
      fireRow = row;
      fireLabels = want;
    }
    // TARGET SEATS FREE -> fire the Telegram alert with the direct booking link.
    const link = `https://in.bookmyshow.com/movies/${cfg.city_code}/seat-layout/${evt}/${first.venueCode}/${first.sid}/${String(first.date || cfg.date).replaceAll('-', '')}`;
    const msg =
      `🚨 SEATS FREE — AUTO BLOCK! 🚨\n\n` +
      `🎬 ${cfg.movie_title}\n` +
      `🎭 ${first.theater}\n` +
      `⏰ First show: ${first.time} · ${first.date || cfg.date}\n` +
      `💺 Row ${String(fireRow.label).trim()} · Seats ${fireLabels.join(', ')} — ALL AVAILABLE\n\n` +
      `👉 Book & pay now (seat selection page):\n${link}\n\n` +
      `Hurry — these can be gone in seconds!`;
    const sendError = await sendTelegram(cfg.chat_id, msg);
    blockStatus.state = 'fired';
    blockStatus.firedAt = new Date().toISOString();
    blockStatus.link = link;
    if (sendError) {
      // Keep watching for delivery: the alert flow later supplies the chat id.
      blockPendingMessage = msg;
      blockStatus.note = `FIRED — Telegram pending: ${sendError}`;
    } else {
      blockStatus.note = 'FIRED — Telegram sent with the payment link';
      blockConfig = null;
      if (blockTimer) { clearInterval(blockTimer); blockTimer = null; }
      try { await writeFile(seatBlockFile, ''); } catch { /* ignore */ }
    }
    console.log('[seat-block] ' + blockStatus.note);
  } catch (err) {
    blockStatus.note = `check error: ${err.message || err}`;
  } finally {
    cycleBusy = false;
  }
}

function armSeatBlock(cfg, immediate = true) {
  blockConfig = cfg;
  blockPendingMessage = null;
  blockStatus = {
    state: 'armed',
    note: `Armed: Row ${cfg.row} · seats ${cfg.seats.join(',')} — first show on ${cfg.date}${cfg.theater ? ` @ ${cfg.theater}` : ''}`,
    lastCheck: null, firedAt: null, link: null,
  };
  if (!blockTimer) blockTimer = setInterval(() => { if (blockConfig) seatBlockCycle(); }, 60_000);
  if (immediate) seatBlockCycle();
  return blockStatus;
}

function disarmSeatBlock(note) {
  blockConfig = null;
  blockPendingMessage = null;
  if (blockTimer) { clearInterval(blockTimer); blockTimer = null; }
  blockStatus = { state: 'idle', note, lastCheck: null, firedAt: null, link: null };
  return blockStatus;
}

createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/health') {
    return reply(200, { running: true, platforms: ['district', 'bookmyshow'] });
  }
  if (req.method === 'GET' && req.url === '/seat-block/status') {
    return reply(200, blockStatus);
  }
  if (req.method === 'POST' && req.url === '/seat-block/config') {
    let input;
    try { input = await readRequest(req); } catch { return reply(400, { ok: false, note: 'bad body' }); }
    if (!input || input.enabled === false) {
      try { await writeFile(seatBlockFile, ''); } catch { /* ignore */ }
      return reply(200, disarmSeatBlock('Seat blocking disabled'));
    }
    const cfg = {
      movie_title: String(input.movie_title || 'Movie').slice(0, 120),
      city_code: String(input.city_code || '').toLowerCase().slice(0, 40),
      date: /^\d{4}-\d{2}-\d{2}$/.test(input.date || '') ? input.date : '2026-12-17',
      theater: String(input.theater || '').trim().slice(0, 120),
      row: String(input.row || 'H').trim().slice(0, 10).toUpperCase(),
      rows: expandRows(input.rows || input.row || ''),
      seats: String(input.seats || '').split(/[,\s]+/).filter((x) => /^\d{1,3}$/.test(x) || /^any\d{1,2}$/i.test(x)).slice(0, 10),
      events: String(input.event_code || 'ET00439706').split(',').map((x) => x.trim()).filter((x) => /^ET\d{1,20}$/.test(x)).slice(0, 5),
      audi: String(input.audi || '').trim().slice(0, 40).toUpperCase() || null,
      slug: String(input.slug || 'avengers-doomsday').replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 80),
      language: input.language ? String(input.language).slice(0, 40) : null,
      chat_id: input.chat_id ? Number(input.chat_id) : null,
    };
    if (!cfg.city_code || !cfg.seats.length) {
      return reply(400, { ok: false, note: 'city_code and at least one seat number are required' });
    }
    try { await writeFile(seatBlockFile, JSON.stringify(cfg)); } catch { /* ignore */ }
    return reply(200, { ok: true, ...armSeatBlock(cfg) });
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

// Re-arm a persisted seat-block config after a service restart.
await loadEnvFile();
try {
  const raw = await readFile(seatBlockFile, 'utf8');
  const cfg = raw.trim() ? JSON.parse(raw) : null;
  if (cfg?.seats?.length && cfg?.city_code) {
    armSeatBlock(cfg, false);
    console.log('[seat-block] re-armed: Row ' + cfg.row + ' seats ' + cfg.seats.join(','));
  }
} catch { /* no persisted config */ }
