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
