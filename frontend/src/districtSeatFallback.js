import { showMinutes, showtimeKey } from './showtimeFilters.js';

export const formatKey = (value) => String(value || '').toLowerCase().replace(/ms[\s-]*inf(?:inity)?[\s-]*(?:vsn|vision)/g, 'msinfinityvision')
  .replace(/\bvsn\b/g, 'vision').replace(/[^a-z0-9]/g, '');

const screenNumber = (show) => String(show.audi ?? '').match(/\b(?:audi|screen|sc)\s*0*(\d+)\b/i)?.[1];

function slotKey(show) {
  const minutes = showMinutes(show);
  const language = String(show.language ?? '').trim().toLowerCase();
  const format = formatKey(show.format);
  return show.sid && show.date && Number.isFinite(minutes) && language && format
    ? JSON.stringify([show.date, minutes, language, format]) : null;
}

/**
 * The District listing of a BookMyShow show, from the sessions of one theatre.
 * Two screens can run the same film at once, so anything short of a single
 * candidate on each platform returns null: no map is better than a wrong one.
 */
export function districtMatch(show, theatreSessions) {
  const slot = show.platform === 'bookmyshow' && slotKey(show);
  if (!slot) return null;
  const sameSlot = (platform) => [...new Map(theatreSessions
    .filter((session) => session.platform === platform && slotKey(session) === slot)
    .map((session) => [showtimeKey(session), session])).values()];
  const district = sameSlot('district');
  if (district.length !== 1 || sameSlot('bookmyshow').length !== 1) return null;
  const screens = [screenNumber(show), screenNumber(district[0])];
  return screens.every(Boolean) && screens[0] !== screens[1] ? null : district[0];
}

/** Load a show's seats; when BookMyShow has no usable map, use District's for the same show. */
export async function loadWithDistrictFallback(show, load, signal) {
  let response;
  let failure;
  try {
    response = await load(show);
  } catch (error) {
    failure = error;
  }
  // A saved older map still helps, but District's live one is better when it exists.
  const usable = response?.data?.available && response.data.rows?.length && !response.data.stale;
  if (show.platform === 'bookmyshow' && !usable && !signal?.aborted) {
    try {
      const match = show.districtMatch ?? await show.findDistrictMatch?.();
      const district = match && !signal?.aborted ? await load(match) : null;
      if (district?.data?.available && district.data.rows?.length) {
        return { ...district, data: { ...district.data, map_source: 'district' } };
      }
    } catch { /* Report BookMyShow's own result below. */ }
  }
  if (failure) throw failure;
  return response;
}
