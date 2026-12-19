const indiaOffset = 330 * 60_000;

export function districtShowMoment(value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw)) return null;
  const timestamp = Date.parse(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : raw + "Z");
  if (!Number.isFinite(timestamp)) return null;
  const local = new Date(timestamp + indiaOffset).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function matchesTimeWindow(value: unknown, window?: string | null) {
  if (!window) return true;
  const match = String(value ?? "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return false;
  const [, hh, mm, meridiem] = match;
  const h = Number(hh), m = Number(mm);
  if (m > 59 || (meridiem ? h < 1 || h > 12 : h > 23)) return false;
  const hour = meridiem ? h % 12 + (meridiem.toUpperCase() === "PM" ? 12 : 0) : h;
  const period = hour < 5 || hour >= 21 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  return window === period;
}

export function bmsSessionMatches(
  ad: { sessionId?: unknown; showDateCode?: unknown; availStatus?: unknown },
  dateCode: string,
  sessionLanguage: string,
  language: string,
  time: unknown,
  window?: string | null,
) {
  return Boolean(ad.sessionId) && String(ad.showDateCode ?? "") === dateCode &&
    String(ad.availStatus ?? "") !== "0" &&
    (!language || sessionLanguage.trim().toLowerCase() === language.trim().toLowerCase()) &&
    matchesTimeWindow(time, window);
}

export function bmsShowtimesDate(value: string) {
  try {
    const url = new URL(value);
    if (url.origin !== "https://in.bookmyshow.com") return null;
    return url.pathname.match(/^\/movies\/[^/]+\/[^/]+\/buytickets\/ET\d+\/(\d{8})\/?$/i)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function bmsBookingLinks(
  listing: string,
  regionCode: string,
  show: { eventCode: string; venueCode: string; sessionId: string; dateCode: string },
) {
  if (bmsShowtimesDate(listing) !== show.dateCode) return null;

  const exactIdentity = /^[a-z0-9-]+$/i.test(regionCode) && /^ET\d+$/i.test(show.eventCode) &&
    /^[a-z0-9]{1,16}$/i.test(show.venueCode) && /^\d+$/.test(show.sessionId);
  const seatUrl = exactIdentity
    ? `https://in.bookmyshow.com/movies/${regionCode.toLowerCase()}/seat-layout/${show.eventCode.toUpperCase()}/${show.venueCode.toUpperCase()}/${show.sessionId}/${show.dateCode}`
    : null;
  return { showtimesUrl: new URL(listing).href, seatUrl };
}

export function bmsSeatRedirectMatches(seatUrl: string, location: string | null) {
  if (!location) return true;
  const expected = new URL(seatUrl);
  let redirect: URL;
  try {
    redirect = new URL(location, expected);
  } catch {
    return false;
  }
  if (redirect.origin !== expected.origin) return false;
  if (/\/seat-layout\//i.test(redirect.pathname)) {
    // The region slug may be canonicalized; all four session fields must match.
    return redirect.pathname.replace(/\/+$/, "").split("/").slice(-4).join("/").toLowerCase() ===
      expected.pathname.split("/").slice(-4).join("/").toLowerCase();
  }
  const datedListing = redirect.pathname.match(/\/buytickets\/ET\d+\/(\d{8})\/?$/i);
  return !datedListing || datedListing[1] === expected.pathname.split("/").at(-1);
}
