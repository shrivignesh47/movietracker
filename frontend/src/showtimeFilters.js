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

/** Today's date in Asia/Kolkata as YYYY-MM-DD (the format sessions carry). */
export function todayISO(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(now);
}

/** A show that starts within the next two hours — the "Starting soon" pill. */
export function startingSoon(show, now = new Date()) {
  const minutes = showMinutes(show);
  if (!Number.isFinite(minutes)) return false;
  if (show.date && show.date !== todayISO(now)) return false;
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(now).split(':');
  const nowMinutes = (Number(hour) % 24) * 60 + Number(minute);
  return minutes >= nowMinutes && minutes <= nowMinutes + 120;
}

export function showPrice(show) {
  return Number.isFinite(show.price) && show.price > 0 ? show.price : Infinity;
}

export function mappedSeatCounts(seats) {
  let available = 0;
  let unknown = 0;
  for (const seat of seats) {
    if (seat.status === 'available') available++;
    else if (seat.status !== 'unavailable') unknown++;
  }
  return { available, unknown, total: seats.length };
}

function listedTiers(session) {
  return String(session.tiers ?? '').split(' · ').flatMap((tier) => {
    const match = tier.match(/^(.+?)\s+₹([\d,]+(?:\.\d+)?)(?:\s*\((\d+)\/(\d+)\))?\s*$/);
    if (!match) return [];
    const price = Number(match[2].replace(/,/g, ''));
    const available = match[3] == null || Number(match[3]) > Number(match[4]) ? null : Number(match[3]);
    return Number.isFinite(price) && price > 0 ? [{ label: match[1], price, available }] : [];
  });
}

const sectionKey = (name) => String(name ?? '').trim().toLowerCase()
  .replace(/\s*\+\s*3d$/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Some halls keep a section off BookMyShow, but its map still draws those seats as free.
 * Such a section has no price and is missing from the show's ticket types. Names alone
 * are not enough: "SLIDER" on a map can be "XLSLIDER" in the ticket types.
 */
export function closeOffSaleSeats(show, layout) {
  if (show.platform !== 'bookmyshow' || !layout?.rows?.length) return layout;
  const listed = new Set(String(show.tiers ?? '').split(' · ')
    .map((tier) => sectionKey(tier.replace(/\s*₹.*$/, ''))).filter(Boolean));
  const priced = (seat) => Number.isFinite(seat.price) && seat.price > 0;
  const seats = layout.rows.flatMap((row) => row.seats ?? []);
  if (!listed.size || !seats.some(priced)) return layout;
  const pricedSections = new Set(seats.filter(priced).map((seat) => sectionKey(seat.section)));
  const offSale = (seat) => {
    const section = sectionKey(seat.section);
    return Boolean(section) && !pricedSections.has(section) && !listed.has(section);
  };
  if (!seats.some(offSale)) return layout;
  return { ...layout, rows: layout.rows.map((row) => ({
    ...row, seats: (row.seats ?? []).map((seat) => offSale(seat) ? { ...seat, status: 'unavailable', offSale: true } : seat),
  })) };
}

export function seatPricesForShow(show, layout) {
  const candidates = new Map();
  for (const tier of [...(layout?.availability?.sections ?? []), ...listedTiers(show)]) {
    const label = sectionKey(tier.label);
    if (!label || !Number.isFinite(tier.price) || tier.price < 0) continue;
    if (!candidates.has(label)) candidates.set(label, new Set());
    candidates.get(label).add(tier.price);
  }
  return (seat) => {
    if (Number.isFinite(seat.price) && seat.price >= 0) return seat.price;
    const matching = candidates.get(sectionKey(seat.section));
    return matching?.size === 1 ? matching.values().next().value : null;
  };
}

export function ticketPriceBands(session, layout) {
  const validPrice = (price) => Number.isFinite(price) && price > 0;
  const sections = (layout?.availability?.sections ?? []).filter(({ price }) => validPrice(price));
  const seats = (layout?.rows ?? []).flatMap((row) => row.seats).filter(({ price }) => validPrice(price));
  const listed = [...new Map(listedTiers(session).map((tier) => [JSON.stringify(tier), tier])).values()];
  if (layout?.rows?.length) {
    const byPrice = new Map([...sections, ...listed].map(({ price }) => [price, []]));
    // Listing prices may be rounded. Prefer the map's exact prices and layout section prices.
    if (seats.length) {
      byPrice.clear();
      for (const { price } of sections) byPrice.set(price, []);
    }
    for (const seat of seats) {
      if (!byPrice.has(seat.price)) byPrice.set(seat.price, []);
      byPrice.get(seat.price).push(seat);
    }
    return [...byPrice].sort(([a], [b]) => a - b).map(([price, mapped]) => {
      const { available, unknown, total } = mappedSeatCounts(mapped);
      return { price, available: available || (total && !unknown ? 0 : null), partial: unknown > 0 };
    });
  }
  const entries = sections.length ? sections : listed;
  const counts = new Map();
  for (const { price, available } of entries) {
    const previous = counts.has(price) ? counts.get(price) : 0;
    counts.set(price, previous === null || !Number.isSafeInteger(available) || available < 0
      ? null : previous + available);
  }
  return [...counts].sort(([a], [b]) => a - b).map(([price, available]) => ({ price, available }));
}

/** The cheapest price that may still have seats: null when every price is sold out, undefined when none is listed. */
export function lowestOpenPrice(bands) {
  if (!bands.length) return undefined;
  return bands.find(({ available }) => available !== 0)?.price ?? null;
}

export function showtimeKey(show) {
  return JSON.stringify([show.platform, show.city, show.date, show.venueCode, show.eventCode, show.sid]);
}

export function groupSeatTimings(sessions) {
  const groups = new Map();
  const seen = new Set();
  for (const session of sessions) {
    const identity = showtimeKey(session);
    if (session.sid && seen.has(identity)) continue;
    if (session.sid) seen.add(identity);
    const minutes = showMinutes(session);
    const time = Number.isFinite(minutes) ? minutes : session.time;
    const format = session.format?.toLowerCase().replace(/\bvsn\b/g, 'vision').replace(/[^a-z0-9]/g, '') || '';
    const language = session.language?.trim().toLowerCase() || '';
    const slot = JSON.stringify([session.date, time]);
    const key = JSON.stringify([slot, language, format]);
    if (!groups.has(key)) groups.set(key, { slot, language, format, options: [] });
    groups.get(key).options.push(session);
  }

  for (const [key, group] of groups) {
    if (group.language && group.format) continue;
    const compatible = [...groups.values()].filter((other) => other !== group && other.slot === group.slot &&
      (!group.language || !other.language || other.language === group.language) &&
      (!group.format || !other.format || other.format === group.format));
    if (compatible.length !== 1) continue;
    const [match] = compatible;
    // Merge partial metadata into one unambiguous listing from the other provider.
    if (!match.language || !match.format || group.options.length !== 1 || match.options.length !== 1 ||
        group.options[0].platform === match.options[0].platform) continue;
    match.options.push(group.options[0]);
    groups.delete(key);
  }
  return new Map([...groups]
    .sort(([, a], [, b]) => showMinutes(a.options[0]) - showMinutes(b.options[0]))
    .map(([key, group]) => [key, group.options]));
}

export function bookMyShowSeatUrl(show) {
  if (show.platform !== 'bookmyshow' || !/^[a-z0-9-]+$/i.test(show.city ?? '') ||
      !/^ET\d+$/i.test(show.eventCode ?? '') || !/^[a-z0-9]{1,16}$/i.test(show.venueCode ?? '') ||
      !/^\d+$/.test(show.sid ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(show.date ?? '')) return null;
  return `https://in.bookmyshow.com/movies/${show.city}/seat-layout/${show.eventCode}/${show.venueCode}/${show.sid}/${show.date.replaceAll('-', '')}`;
}

/** Monogram for a theatre when no logo image is available (e.g. "PVR: Brookefields Mall" → "PB"). */
export function theatreInitials(name) {
  const words = String(name || '').split(/[^\p{L}\p{N}]+/u).filter((word) => word && !/^(?:theatres?|cinemas?|a|c)$/i.test(word));
  if (!words.length) return 'TM';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase();
}

/** A steady colour for a theatre's monogram, so each one is easy to spot in a list. */
export function theatreHue(name) {
  let hash = 0;
  for (const letter of String(name || '')) hash = (hash * 31 + letter.codePointAt(0)) % 360;
  return hash;
}

/**
 * One seat view for a showtime that both platforms list: pick the session most
 * likely to carry a live seat map (available first, District as tie-break — its
 * layout reports per-seat status), never the platform itself as a choice.
 */
export function pickSeatSession(options) {
  const score = (option) =>
    ((Number.isFinite(option.avail) && option.avail > 0) ? 2 : 0) + (option.platform === 'district' ? 1 : 0);
  return [...options].sort((a, b) => score(b) - score(a))[0];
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

/** How long ago a seat map was read, such as "updated 3 min ago". */
export function seatMapAge(layout, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(layout?.snapshot_at)) / 60_000);
  if (!Number.isFinite(minutes)) return 'from an earlier check';
  if (minutes < 1) return 'updated just now';
  return minutes < 60 ? `updated ${minutes} min ago` : `updated ${Math.floor(minutes / 60)} hr ago`;
}
