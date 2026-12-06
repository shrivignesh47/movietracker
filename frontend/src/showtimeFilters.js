export const dayparts = ['Morning', 'Afternoon', 'Evening', 'Night'];

export function showMinutes(show) {
  const time = String(show.time ?? '').trim();
  const match = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return Infinity;
  const [, hours, minutes, meridiem] = match;
  if (+minutes > 59 || (meridiem ? +hours < 1 || +hours > 12 : +hours > 23)) return Infinity;
  return (meridiem ? +hours % 12 + (meridiem.toUpperCase() === 'PM' ? 12 : 0) : +hours) * 60 + +minutes;
}

export function showDaypart(show) {
  const minutes = showMinutes(show);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 300 || minutes >= 1260) return 'Night';
  if (minutes < 720) return 'Morning';
  if (minutes < 1020) return 'Afternoon';
  return 'Evening';
}

export function showPrice(show) {
  return Number.isFinite(show.price) && show.price > 0 ? show.price : Infinity;
}

export function showtimeKey(show) {
  return JSON.stringify([show.platform, show.city, show.date, show.venueCode, show.eventCode, show.sid]);
}

export function bookMyShowSeatUrl(show) {
  if (show.platform !== 'bookmyshow' || !/^[a-z0-9-]+$/i.test(show.city ?? '') ||
      !/^ET\d+$/i.test(show.eventCode ?? '') || !/^[a-z0-9]{1,16}$/i.test(show.venueCode ?? '') ||
      !/^\d+$/.test(show.sid ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(show.date ?? '')) return null;
  return `https://in.bookmyshow.com/movies/${show.city}/seat-layout/${show.eventCode}/${show.venueCode}/${show.sid}/${show.date.replaceAll('-', '')}`;
}

export function groupShowtimes(sessions) {
  const groups = new Map();
  const seen = new Set();
  for (const [index, session] of sessions.entries()) {
    const listing = showtimeKey(session);
    if (session.sid && seen.has(listing)) continue;
    if (session.sid) seen.add(listing);
    const minutes = showMinutes(session);
    const key = Number.isFinite(minutes) ? minutes : 'listing-' + index;
    if (!groups.has(key)) groups.set(key, { key, time: session.time, options: [] });
    groups.get(key).options.push(session);
  }
  return [...groups.values()];
}
