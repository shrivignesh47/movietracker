import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { createProviderCache } from "./workload.ts";
import { drainTelegramQueue } from "./delivery.ts";
import { drainBookingEmails } from "./email.ts";
import { recoverRazorpayPayments } from "./payments.ts";
import { bookingEmailConfig } from "../_shared/booking-email.ts";
import { siteOrigin } from "../_shared/payu.ts";
import { bmsBookingLinks, bmsSeatRedirectMatches, bmsSessionMatches, bmsShowtimesDate, districtShowMoment, matchesTimeWindow } from "./show-match.ts";

const providerCache = createProviderCache();
const seatPageCache = createProviderCache((url, options) => fetch(url, { ...options, redirect: "manual" }));

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36";
const BMS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const TZ_OFFSET_MINUTES = 330; // IST

/** District's guest token is generated client-side per request. */
function guestToken(): string {
  let digits = "";
  for (let i = 0; i < 18; i++) digits += Math.floor(Math.random() * 10);
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let suffix = "";
  for (let i = 0; i < 11; i++) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${Date.now()}_${digits}_${suffix}`;
}

/** BMS x-bms-id is made up by the web client: 1.<9 digits>.<epoch_ms>. */
function bmsId(): string {
  return `1.${Math.floor(Math.random() * 9e8 + 1e8)}.${Date.now()}`;
}

function bmsHeaders(accept: string): Record<string, string> {
  return {
    accept,
    "accept-language": "en-IN,en;q=0.9",
    "user-agent": BMS_UA,
    referer: "https://in.bookmyshow.com/",
    "x-app-code": "WEBV2",
    "x-platform-code": "WEB",
    "x-platform": "WEB",
    "x-bms-id": bmsId(),
  };
}

// ---------------------------------------------------------------------------
// BookMyShow regions: city_code (District-style key) → BMS slug/code
// ---------------------------------------------------------------------------
type BmsRegion = { code: string; slug: string; name: string; lat: string; lng: string; aliases: string[] };

let bmsRegionCache: { regions: BmsRegion[]; at: number } | null = null;
const BMS_REGION_TTL = 6 * 60 * 60 * 1000; // 6h

async function fetchBmsRegions(deadline: AbortSignal): Promise<BmsRegion[] | null> {
  if (bmsRegionCache && Date.now() - bmsRegionCache.at < BMS_REGION_TTL) return bmsRegionCache.regions;
  try {
    const { data: json } = await providerCache.read(
      "https://in.bookmyshow.com/api/explore/v1/discover/regions",
      bmsHeaders("application/json"), (response) => response.json(), deadline,
    );
    const bms = json?.BookMyShow ?? json;
    const list = [...(bms?.TopCities ?? []), ...(bms?.OtherCities ?? [])];
    const regions: BmsRegion[] = list
      .filter((c: any) => c?.RegionSlug && c?.RegionCode)
      .map((c: any) => ({
        code: String(c.RegionCode),
        slug: String(c.RegionSlug),
        name: String(c.RegionName ?? c.RegionSlug),
        lat: String(c.Lat ?? ""),
        lng: String(c.Long ?? ""),
        aliases: Array.isArray(c.Alias) ? c.Alias.map((a: any) => String(a)) : [],
      }));
    if (!regions.length) return null;
    bmsRegionCache = { regions, at: Date.now() };
    return regions;
  } catch {
    return null;
  }
}

const bmsNorm = (s: string) =>
  String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Alphanumeric-only form for venue matching (stored slugs vs display names). */
const theaterNorm = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Venue matching must tolerate how the alert was stored: a slug picked from an
 * older suggestion list ("karpagam-grandplex-sundarapuram") has to match the
 * platform's display name ("Karpagam Grandplex, Sundarapuram"), and also the
 * shorter form ("Karpagam Grandplex"). One-way includes can't do that.
 */
function theaterMatches(venueName: string, targetNorm: string): boolean {
  const n = theaterNorm(venueName);
  if (!n || !targetNorm) return false;
  if (n === targetNorm) return true;
  // Substring matching needs a real target — a stray 1–2 char query must not
  // "match" every venue in the city.
  if (targetNorm.length < 3) return false;
  if (n.includes(targetNorm)) return true;
  return targetNorm.includes(n) && n.length >= 5;
}

function bmsCommonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

function bmsBoundaryIn(hay: string, needle: string): boolean {
  let idx = hay.indexOf(needle);
  while (idx !== -1) {
    const before = idx === 0 ? "-" : hay[idx - 1];
    const after = idx + needle.length >= hay.length ? "-" : hay[idx + needle.length];
    if (before === "-" && after === "-") return true;
    idx = hay.indexOf(needle, idx + 1);
  }
  return false;
}

function resolveBmsRegion(regions: BmsRegion[], cityCode: string): BmsRegion | null {
  const q = bmsNorm(cityCode);
  if (!q) return null;
  const qTokens = q.split("-").filter((t) => t.length >= 3);
  const code = String(cityCode).trim().toLowerCase();

  for (const r of regions) {
    if (bmsNorm(r.slug) === q || r.code.toLowerCase() === code) return r;
  }
  for (const r of regions) {
    if (bmsNorm(r.name) === q || r.aliases.some((a) => bmsNorm(a) === q)) return r;
  }
  for (const r of regions) {
    const names = [r.name, r.slug, ...r.aliases].map(bmsNorm);
    const tokens = new Set(names.flatMap((n) => n.split("-").filter((t) => t.length >= 4)));
    if (qTokens.some((t) => t.length >= 4 && tokens.has(t))) return r;
  }
  for (const r of regions) {
    const names = [r.name, r.slug, ...r.aliases].map(bmsNorm);
    if (names.some((n) => n.length >= 5 && (bmsBoundaryIn(n, q) || bmsBoundaryIn(q, n)))) return r;
  }
  for (const r of regions) {
    const cTokens = [r.name, r.slug, ...r.aliases].map(bmsNorm).flatMap((n) => n.split("-"));
    if (qTokens.some((t) => t.length >= 5 && cTokens.some((c) => c.length >= 5 && bmsCommonPrefix(t, c) >= 5))) {
      return r;
    }
  }
  return null;
}

/** Today's date in IST as BMS dateCode (YYYYMMDD). */
function bmsTodayCode(): string {
  return new Date(Date.now() + TZ_OFFSET_MINUTES * 60000).toISOString().slice(0, 10).replace(/-/g, "");
}

/** Extract window.__INITIAL_STATE__ JSON via string-aware brace matching. */
function extractInitialState(html: string): any | null {
  const startIdx = html.indexOf("window.__INITIAL_STATE__");
  if (startIdx === -1) return null;
  const braceStart = html.indexOf("{", startIdx);
  if (braceStart === -1) return null;
  let depth = 0, end = -1, inStr = false, esc = false;
  for (let i = braceStart; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end <= braceStart) return null;
  try {
    return JSON.parse(html.slice(braceStart, end + 1));
  } catch {
    return null;
  }
}

async function bmsFetchPage(regionSlug: string, movieSlug: string, et: string, dateCode: string, deadline: AbortSignal, language?: string | null) {
  const url = new URL(`https://in.bookmyshow.com/movies/${regionSlug}/${movieSlug}/buytickets/${et}/${dateCode}`);
  const variantLanguage = et === "ET00526306" ? "english" : et === "ET00526312" ? "tamil" : "";
  if (movieSlug === "avengers-doomsday" && variantLanguage) {
    url.searchParams.set("etCodes", et);
    url.searchParams.set("language", variantLanguage);
    url.searchParams.set("refEventCode", "ET00439706");
  } else if (language) {
    url.searchParams.set("language", language.toLowerCase());
  }
  const { status, data: page } = await providerCache.read(
    url.href, bmsHeaders("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"),
    async (response) => {
      const data = bmsDynamicData(extractInitialState(await response.text()), dateCode);
      return data ? { data, finalUrl: response.url } : null;
    }, deadline,
  );
  const finalUrl = page?.finalUrl ?? "";
  return { status, data: page?.data ?? null, url: finalUrl, dateMatched: bmsShowtimesDate(finalUrl) === dateCode };
}

function bmsDynamicData(state: any, dateCode: string): any | null {
  const queries = state?.showtimesFunctionalApi?.queries ?? {};
  const keys = Object.keys(queries).filter((k) => k.startsWith("fetchPrimaryDynamic"));
  const key = keys.find((k) => k.includes(dateCode) && queries[k]?.data?.data) ?? keys[0];
  return key ? queries[key]?.data?.data ?? null : null;
}

/**
 * Date chips: `cta.additionalData.dateCode`, or `item.id` with a `date-*`
 * styleId (disabled chips carry no cta data at all).
 */
function bmsChipsOf(data: any): string[] {
  const raw: string[] = [];
  for (const sticky of data?.topStickyWidgets ?? []) {
    for (const item of sticky?.data ?? []) {
      const style = String(item?.styleId ?? "");
      const ctaCode = String(item?.cta?.additionalData?.dateCode ?? "");
      const idCode = String(item?.id ?? "");
      let code = "";
      if (/^\d{8}$/.test(ctaCode)) code = ctaCode;
      else if (style.startsWith("date") && /^\d{8}$/.test(idCode)) code = idCode;
      if (!code || style === "date-disabled") continue;
      raw.push(code);
    }
  }
  return [...new Set(raw)].sort();
}

/** "Hindi • 2D | BARCO …" → language is the first segment before "•". */
function bmsLanguageOf(fmtStr: any): string {
  const segs = String(fmtStr ?? "").split("|").map((x) => x.trim()).filter(Boolean);
  const bits = (segs[0] ?? "").split("•").map((x) => x.trim()).filter(Boolean);
  return bits[0] ?? "";
}

/** Venue name → session count from a showtimes payload (language aware). */
function matchesScreeningFormat(format: unknown, requested?: string | null) {
  return !requested || String(format ?? "").match(/\b[23]D\b/i)?.[0].toUpperCase() === requested;
}

function bmsVenuesOf(data: any, dateCode: string, language?: string | null, screeningFormat?: string | null, window?: string | null) {
  const out: { name: string; time: string; eventCode: string; venueCode: string; sessionId: string; dateCode: string }[] = [];
  const want = String(language ?? "").trim().toLowerCase();
  for (const w of data?.showtimeWidgets ?? []) {
    if (w?.type !== "groupList") continue;
    for (const g of w?.data ?? []) {
      for (const c of g?.data ?? []) {
        if (c?.type !== "venue-card") continue;
        const name =
          c?.additionalData?.venueName ??
          c?.header?.data?.components?.[1]?.data?.data?.[0]?.components?.[0]?.text ??
          "Unknown theatre";
        for (const sec of c?.showtimesSections ?? []) {
          for (const s of sec?.showtimes ?? []) {
            const ad = s?.additionalData ?? {};
            const widgets = s?.customGestureCTA?.additionalData?.bottomSheetData?.widgets ?? [];
            const fmt = widgets.find((x: any) => x?.layoutId === "format-container")?.variableData?.format;
            const time = String(ad.showTime || s.title || "");
            if (!bmsSessionMatches(ad, dateCode, bmsLanguageOf(fmt) || String(ad.language ?? ""), want, time, window) ||
                !matchesScreeningFormat(fmt, screeningFormat)) continue;
            out.push({
              name: String(name), time, dateCode,
              eventCode: String(ad.eventCode ?? ad.eventId ?? "").toUpperCase(),
              venueCode: String(ad.venueCode ?? c?.additionalData?.venueCode ?? c?.id ?? ""),
              sessionId: String(ad.sessionId),
            });
          }
        }
      }
    }
  }
  return out;
}

function bmsOpenedShow(
  listing: string,
  regionCode: string,
  show: ReturnType<typeof bmsVenuesOf>[number],
) {
  const links = bmsBookingLinks(listing, regionCode, show);
  if (!links) return null;
  return {
    open: true, theaterName: show.name, bookableUrl: links.showtimesUrl,
    seatUrl: links.seatUrl, showDate: show.dateCode, showTime: show.time,
  };
}

/** Resolve ET + slug + poster from the city listing (by ET or by title). */
async function bmsResolveMovie(region: BmsRegion, et: string | null, title: string | null, deadline: AbortSignal) {
  const urls = [
    `https://in.bookmyshow.com/api/explore/v1/discover/movies?city=${encodeURIComponent(region.slug)}&region=${encodeURIComponent(region.code)}`,
    `https://in.bookmyshow.com/api/explore/v1/discover/home/${encodeURIComponent(region.slug)}?region=${encodeURIComponent(region.code)}&embedded=true&lat=${region.lat}&lon=${region.lng}`,
  ];
  const wantEt = et ? et.toUpperCase() : null;
  const wantTitle = title ? bmsNorm(title) : null;
  for (const url of urls) {
    try {
      const { data: json } = await providerCache.read(
        url, bmsHeaders("application/json"), (response) => response.json(), deadline,
      );
      for (const listing of json?.listings ?? []) {
        for (const card of listing?.cards ?? []) {
          const m = String(card?.ctaUrl ?? "").match(/\/movies\/([^/]+)\/([^/]+)\/(ET\d+)/);
          if (!m) continue;
          const cardTitle = (card?.text ?? [])
            .map((t: any) => (t?.components ?? []).map((x: any) => String(x?.text ?? "")).join(""))
            .find((s: string) => s.trim());
          if (wantEt) {
            if (m[3].toUpperCase() === wantEt) {
              return { et: m[3], slug: m[2], citySlug: m[1], title: cardTitle?.trim() ?? null, poster: card?.image?.url ?? null };
            }
          } else if (wantTitle && cardTitle && bmsNorm(cardTitle) === wantTitle) {
            return { et: m[3], slug: m[2], citySlug: m[1], title: cardTitle.trim(), poster: card?.image?.url ?? null };
          }
        }
      }
    } catch {
      /* try next url */
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// District title → MV id. Every alert watches BOTH platforms, but only the
// primary platform's id is guaranteed to be stored — the other side is
// resolved from the city listing (same grid/prose/JSON-LD walk as
// scrape-movies) and persisted so later runs skip the fetch.
// ---------------------------------------------------------------------------
const districtResolveCache = new Map<string, { id: string | null; at: number }>();
const DISTRICT_RESOLVE_TTL = 10 * 60 * 1000; // listings rotate — don't cache forever

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));

async function districtResolveMovie(cityCode: string, title: string, deadline: AbortSignal): Promise<string | null> {
  const norm = (s: string) => String(s).toLowerCase().replace(/&[a-z]+;/gi, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const want = norm(title);
  if (!want || !cityCode) return null;
  const key = `${cityCode}::${want}`;
  const hit = districtResolveCache.get(key);
  if (hit && Date.now() - hit.at < DISTRICT_RESOLVE_TTL) return hit.id;

  let id: string | null = null;
  try {
    const { data: html } = await providerCache.read(`https://www.district.in/movies?city=${encodeURIComponent(cityCode)}`, {
      accept: "text/html,application/xhtml+xml",
        "accept-language": "en-IN,en;q=0.9",
        "user-agent": UA,
        "x-app-type": "ed_mweb",
        "x-guest-token": guestToken(),
        "x-request-id": crypto.randomUUID(),
    }, (response) => response.text(), deadline);
    if (html) {
      const cand = new Map<string, string>(); // MV id → normalized title
      let m: RegExpExecArray | null;

      // layers 1+2: rendered grid cards (h5 title) + inline prose links
      const anchorRe =
        /<a href="https:\/\/www\.district\.in\/movies\/([a-z0-9-]+)-movie-tickets-(MV\d+)"[^>]*>([\s\S]{0,3000}?)(?=<a href="https:\/\/www\.district\.in\/movies\/|<\/div>\s*<\/div>\s*<\/div>\s*<section|$)/g;
      while ((m = anchorRe.exec(html))) {
        const [, , mv, inner] = m;
        if (cand.has(mv)) continue;
        const h5 = inner.match(/<h5[^>]*>([^<]{2,90})<\/h5>/);
        const txt =
          h5?.[1] ??
          inner.match(/^([^<]{2,90})<\/a>/)?.[1] ??
          inner.replace(/<[^>]+>/g, "").split(",")[0].trim();
        if (txt.length >= 2 && txt.length <= 90) cand.set(mv, norm(decodeEntities(txt)));
      }

      // layer 3: JSON-LD ItemList (name/URL)
      const scriptRe = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
      while ((m = scriptRe.exec(html))) {
        let data: any;
        try {
          data = JSON.parse(m[1]);
        } catch {
          continue;
        }
        for (const item of Array.isArray(data?.itemListElement) ? data.itemListElement : []) {
          const mt = String(item?.url ?? "").match(/\/movies\/([a-z0-9-]+)-movie-tickets-(MV\d+)/i);
          if (mt && item?.name && !cand.has(mt[2])) cand.set(mt[2], norm(String(item.name)));
        }
      }

      // Exact normalized match wins ("Train" → "Train"). Otherwise fall back
      // to containment for titles typed with extra words ("Train movie") —
      // but only when exactly ONE listing matches, so ambiguity never guesses
      // a wrong movie id.
      const exact = [...cand.entries()].find(([, t]) => t === want);
      if (exact) {
        id = exact[0];
      } else if (want.length >= 4) {
        const partial = [...cand.entries()].filter(
          ([, t]) => t.length >= 4 && (t.includes(want) || want.includes(t))
        );
        if (partial.length === 1) id = partial[0][0];
      }
    }
  } catch {
    /* network/parse failure → no id, retried after the TTL */
  }
  if (id && !deadline.aborted) {
    if (districtResolveCache.size >= 512) districtResolveCache.clear();
    districtResolveCache.set(key, { id, at: Date.now() });
  }
  return id;
}

/**
 * BookMyShow booking-open check.
 * Walks every date chip BMS offers (today + next days) because advance
 * bookings can open for a future date while today has no shows yet.
 */
async function checkBookMyShow(alert: any, deadline: AbortSignal) {
  const regions = await fetchBmsRegions(deadline);
  if (!regions) return { open: false, note: "bms regions unavailable" };

  const region = resolveBmsRegion(regions, String(alert.city_code ?? ""));
  if (!region) return { open: false, note: `bms does not cover ${alert.city_code}` };

  let et = String(alert.source_movie_id ?? "").trim().toUpperCase();
  if (!/^ET\d+$/.test(et)) et = "";
  let slug = String(alert.slug ?? "").trim();
  const neededResolve = !et || !slug;

  if (neededResolve) {
    const found = await bmsResolveMovie(region, et || null, alert.movie_title, deadline);
    if (!found) return { open: false, note: "movie not found in BMS listing" };
    et = found.et;
    slug = found.slug;
  }
  // Only propagated once a movie page actually loads with these ids, so a bad
  // resolve can never be persisted and replayed every minute.
  const resolved = neededResolve && et && slug ? { resolvedEt: et, resolvedSlug: slug } : {};

  const target = theaterNorm(String(alert.theater_name ?? ""));
  const language = String(alert.language ?? "").trim() || null;
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(alert.target_date ?? ""))
    ? String(alert.target_date).replace(/-/g, "")
    : null;
  const todayCode = bmsTodayCode();
  const languageEvent = String(alert.bms_language_event_code ?? "");
  if (language && /^ET\d+$/.test(languageEvent) && languageEvent !== et) {
    const dateCode = targetDate ?? todayCode;
    const page = await bmsFetchPage(region.slug, slug, languageEvent, dateCode, deadline, language);
    const match = page.dateMatched && bmsVenuesOf(page.data, dateCode, language, alert.screening_format, alert.time_window)
      .find(({ name, eventCode }) => eventCode === languageEvent && (!target || theaterMatches(name, target)));
    const opened = match && bmsOpenedShow(page.url, region.code, match);
    if (opened) return opened;
  }
  if (region.slug === "coimbatore" && slug === "avengers-doomsday" && alert.screening_format !== "2D") {
    const advanceDate = targetDate ?? (todayCode < "20261217" ? "20261217" : todayCode);
    const variants = [
      { id: "ET00526306", language: "English" },
      { id: "ET00526312", language: "Tamil" },
    ].filter((variant) => !language || variant.language.toLowerCase() === language.toLowerCase());
    const matches = await Promise.all(variants.map(async (variant) => {
      const page = await bmsFetchPage(region.slug, slug, variant.id, advanceDate, deadline);
      const venue = page.dateMatched && bmsVenuesOf(page.data, advanceDate, variant.language, alert.screening_format, alert.time_window)
        .find(({ name }) => !target || theaterMatches(name, target));
      return venue && bmsOpenedShow(page.url, region.code, venue);
    }));
    const match = matches.find(Boolean);
    if (match) return match;
  }

  const first = await bmsFetchPage(region.slug, slug, et, targetDate ?? todayCode, deadline, language);
  if (targetDate && first.url && !first.dateMatched) return { open: false, note: "BookMyShow redirected away from the selected date" };
  const firstData = first.data;
  if (!firstData) return { open: false, note: first.status === 404 ? "bms page not found" : "BookMyShow temporarily unavailable" };

  const chips = bmsChipsOf(firstData);
  // A chosen show date narrows the check to that date; otherwise walk every
  // date chip BMS offers (today + next days) because advance bookings can
  // open for a future date while today has no shows yet.
  const dates = targetDate
    ? [targetDate]
    : [...new Set([todayCode, ...chips])].filter((date) => date >= todayCode).sort().slice(0, 4);

  let firstVenueName: string | null = null;

  for (const dateCode of dates) {
    const page = dateCode === (targetDate ?? todayCode) ? first : await bmsFetchPage(region.slug, slug, et, dateCode, deadline, language);
    if (!page.dateMatched) continue;
    const venues = bmsVenuesOf(page.data, dateCode, language, alert.screening_format, alert.time_window);
    if (!venues.length) continue;
    if (!firstVenueName) firstVenueName = venues[0].name;

    const match = venues.find((v) => !target || theaterMatches(v.name, target));
    const opened = match && bmsOpenedShow(page.url, region.code, match);
    if (opened) return { ...opened, ...resolved };
  }

  return { open: false, note: firstVenueName ? "target theater not on sale yet" : "booking not open yet", ...resolved };
}

// ---------------------------------------------------------------------------
// District booking-open check
// ---------------------------------------------------------------------------
async function checkDistrict(alert: any, deadline: AbortSignal) {
  try {
    const contentId = String(alert.source_movie_id ?? "").replace(/^MV/i, "");
    if (!contentId) return { open: false, note: "no district movie id" };
    const today = new Date(Date.now() + TZ_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(alert.target_date ?? ""))
      ? String(alert.target_date)
      : today;
    const q = new URLSearchParams({
      version: "3",
      site_id: "1",
      channel: "mweb",
      child_site_id: "1",
      platform: "district",
      movieCode: "",
      city_key: String(alert.city_code ?? ""),
      content_id: contentId,
      date,
      latitude: "0",
      longitude: "0",
      cinemaOrderLogic: "3",
    });

    const fetchListing = (movieCode = "") => {
      q.set("movieCode", movieCode);
      return providerCache.read(`https://www.district.in/gw/consumer/movies/v5/movie?${q}`, {
        accept: "*/*",
        api_source: "district",
        "x-app-type": "ed_mweb",
        "x-guest-token": guestToken(),
        "user-agent": UA,
      }, (response) => response.json(), deadline);
    };
    const { status, data } = await fetchListing();
    if (status === 400 || status === 204) return { open: false, note: "nothing on District for this city" };
    if (status !== 200 || !data) return { open: false, note: "District temporarily unavailable" };
    // Reached only on a 200 — District answers 204/400 for a bad content_id,
    // so `idOk` tells the caller the MV id was accepted and may be persisted.
    const idOk = true;
    const target = theaterNorm(String(alert.theater_name ?? ""));
    const language = String(alert.language ?? "").trim().toLowerCase();

    // session.mcd → language title, from District's Language filter bucket
    const langMap = new Map<string, string>();
    if (language) {
      const buckets = data?.meta?.filterBuckets;
      const lb = Array.isArray(buckets)
        ? buckets.find((b: any) => String(b?.bucketKey ?? b?.bucketName ?? "").toLowerCase() === "language")
        : null;
      for (const b of lb?.buckets ?? []) {
        if (b?.key && b?.title) langMap.set(String(b.key).toLowerCase(), String(b.title).toLowerCase());
      }
    }

    const cinemasOf = (listing: any) => [
      ...(Array.isArray(listing?.pageData?.nearbyCinemas) ? listing.pageData.nearbyCinemas : []),
      ...(Array.isArray(listing?.pageData?.farCinemas) ? listing.pageData.farCinemas : []),
    ];
    const cinemas = cinemasOf(data);
    const matchingCodes = [...langMap].filter(([, title]) => title === language).map(([code]) => code);
    const listedCodes = new Set(cinemas.flatMap((cinema: any) =>
      (Array.isArray(cinema.sessions) ? cinema.sessions : []).map((s: any) => String(s?.mcd ?? "").toLowerCase())));
    const extraResults = await Promise.all(matchingCodes.filter((code) => !listedCodes.has(code)).slice(0, 4).map(fetchListing));
    for (const result of extraResults) {
      if (result.status === 200 && result.data) cinemas.push(...cinemasOf(result.data));
    }
    if (!cinemas.length) return { open: false, note: "no cinemas listed", idOk };
    let firstVenueName: string | null = null;

    for (const c of cinemas) {
      const name = String(c?.cinemaInfo?.name || "Unknown theatre");
      const matches = (Array.isArray(c?.sessions) ? c.sessions : []).find((s: any) => {
        const moment = districtShowMoment(s?.showTime);
        const sessionLanguage = langMap.get(String(s?.mcd ?? "").toLowerCase()) || String(s?.language ?? "").trim().toLowerCase();
        return s?.sid && String(s?.avail ?? "") !== "0" && moment?.date === date &&
          (!language || sessionLanguage === language) &&
          matchesScreeningFormat(s?.scrnFmt, alert.screening_format) &&
          matchesTimeWindow(moment.time, alert.time_window);
      });
      if (!matches) continue;
      if (!firstVenueName) firstVenueName = name;
      if (!target || theaterMatches(name, target)) {
        return {
          open: true,
          theaterName: name,
          idOk,
          showDate: date.replace(/-/g, ""),
          showTime: districtShowMoment(matches.showTime)?.time,
          districtId: `MV${contentId}`,
          movieSlug: data?.meta?.movie?.slug || "",
          bookableUrl: `https://www.district.in/movies/${data?.meta?.movie?.slug || "movie"}-tickets-MV${contentId}`,
        };
      }
    }
    return { open: false, note: firstVenueName ? "target theater not on sale yet" : "booking not open yet", idOk };
  } catch {
    return { open: false, note: "district check failed" };
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Declared outside try so `finally` can always release the lock.
  let lockOwner: string | null = null;
  let startedAt = 0;
  let admin: any = null;

  try {
    // Access: cron scheduler (x-cron-secret) or a signed-in user JWT.
    const cronSecret = Deno.env.get("CRON_SECRET");
    const cronHeader = req.headers.get("x-cron-secret");
    const scheduled = !!cronSecret && cronHeader === cronSecret;
    let manualUserId: string | null = null;
    if (!scheduled) {
      const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
      if (token) {
        const probe = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        const { data } = await probe.auth.getUser(token);
        manualUserId = data?.user?.id ?? null;
      }
    }
    if (!scheduled && !manualUserId) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    admin = supabaseAdmin;

    // One run at a time: pg_cron fires every minute, and a slow run (lots of
    // alerts) overlapping the next one could double-send a notification.
    // The heartbeat lives in scanner_state and self-expires after 5 minutes,
    // so a crashed run can never wedge the scheduler.
    lockOwner = crypto.randomUUID();
    startedAt = Date.now();
    const { data: gotLock, error: lockError } = await supabaseAdmin.rpc("scanner_try_lock", { p_owner: lockOwner });
    if (lockError) throw lockError;
    if (!gotLock) {
      return new Response(
        JSON.stringify({ ok: true, skipped: "previous check-alerts run still active" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const scanStarted = new Date(Date.now() - (scheduled ? 0 : 60000)).toISOString();
    const { error: expiryError } = await supabaseAdmin.rpc("scanner_expire_trackers", {
      p_user_id: manualUserId,
    });
    if (expiryError) throw expiryError;
    const deadline = AbortSignal.timeout(scheduled ? 39000 : 6000);
    const metricsBefore = providerCache.metrics();
    const results: any[] = [];
    let checkedCount = 0;
    let queuedCount = 0;
    let scanErrors = 0;
    let scanning = true;
    const emailConfig = bookingEmailConfig();
    const emailDelivery = scheduled && emailConfig
      ? drainBookingEmails(supabaseAdmin, emailConfig, startedAt + 51000, () => scanning)
        .catch((error) => { console.error("Booking email queue failed", error?.code); return 0; })
      : Promise.resolve(0);
    const delivery = (scheduled
      ? drainTelegramQueue(supabaseAdmin, botToken, startedAt + 51000, () => scanning)
      : Promise.resolve({ notified: 0, throttled: 0 }))
      .then((stats) => ({ ...stats, error: false }))
      .catch((error) => {
        console.error("Telegram queue could not be drained", error?.code);
        return { notified: 0, throttled: 0, error: true };
      });

    const paymentRecovery = scheduled
      ? recoverRazorpayPayments(supabaseAdmin)
        .catch((error) => { console.error("Razorpay recovery could not run", error?.code); return 0; })
      : Promise.resolve(0);

    const checks: { id: number; note: string | null }[] = [];
    const processAlert = async (alert: any) => {
      const primaryIsDistrict = alert.source === "district";
      const primaryStatus: any = primaryIsDistrict
        ? await checkDistrict(alert, deadline)
        : await checkBookMyShow(alert, deadline);
      let bookingStatus = primaryStatus;
      let platform = primaryIsDistrict ? "District" : "BookMyShow";
      let altStatus: any = null;

      // A fresh title→ET resolve succeeded (and the page loaded with it) —
      // remember the ids so later runs skip the listing walk entirely.
      if (
        primaryStatus.resolvedEt &&
        primaryStatus.resolvedSlug &&
        (String(alert.source_movie_id ?? "") !== primaryStatus.resolvedEt ||
          String(alert.slug ?? "") !== primaryStatus.resolvedSlug)
      ) {
        await supabaseAdmin
          .from("alerts")
          .update({ source_movie_id: primaryStatus.resolvedEt, slug: primaryStatus.resolvedSlug })
          .eq("id", alert.id);
      }

      if (deadline.aborted && !bookingStatus.open) return;

      // EVERY alert watches both platforms — bookings sometimes open on the
      // other one first, so the other side is always checked before giving up.
      // Only the primary platform's id is guaranteed to be stored; the other
      // side resolves its own id from the city listing and persists it.
      if (!bookingStatus.open) {
        const altSource = primaryIsDistrict ? "bookmyshow" : "district";
        const altAlert: any = { ...alert, source: altSource, source_movie_id: null, slug: null };
        let altId = String(alert.alt_source_movie_id ?? "").trim();

        if (altSource === "district") {
          // stored alt id must be a District MV id — anything else (missing,
          // or an ET from an older save) gets resolved from the listing.
          if (!/^MV\d+$/i.test(altId) && !/^\d+$/.test(altId)) {
            altId = (await districtResolveMovie(String(alert.city_code ?? ""), alert.movie_title, deadline)) ?? "";
          }
          if (altId) {
            altAlert.source_movie_id = /^MV/i.test(altId) ? altId : `MV${altId}`;
            altStatus = await checkDistrict(altAlert, deadline);
            // Persist only when District actually accepted the id (a 200),
            // mirroring the BMS write-back — a rejected id never sticks.
            if (
              altStatus.idOk &&
              String(alert.alt_source_movie_id ?? "") !== altAlert.source_movie_id
            ) {
              await supabaseAdmin
                .from("alerts")
                .update({ alt_source_movie_id: altAlert.source_movie_id })
                .eq("id", alert.id);
            }
            // District answers 400 when it has nothing for this movie+city
            // (movie not released there, or District not covering the city) —
            // say that in plain words instead of leaking the http status.
            if (!altStatus.idOk && String(altStatus.note ?? "").startsWith("district http")) {
              altStatus = { open: false, note: "nothing on District for this city" };
            }
          } else {
            altStatus = { open: false, note: "not listed on District" };
          }
        } else {
          // BMS side: keep any stored ET, force a listing resolve for whatever
          // is missing (slug has its own column), persist both once the movie
          // page loads with them.
          altAlert.source_movie_id = /^ET\d+$/i.test(altId) ? altId.toUpperCase() : null;
          altAlert.slug = String(alert.alt_slug ?? "").trim() || null;
          altStatus = await checkBookMyShow(altAlert, deadline);
          if (altStatus.resolvedEt && altStatus.resolvedSlug) {
            const patch: Record<string, string> = {};
            if (String(alert.alt_source_movie_id ?? "") !== altStatus.resolvedEt) {
              patch.alt_source_movie_id = altStatus.resolvedEt;
            }
            if (String(alert.alt_slug ?? "") !== altStatus.resolvedSlug) {
              patch.alt_slug = altStatus.resolvedSlug;
            }
            if (Object.keys(patch).length) {
              await supabaseAdmin.from("alerts").update(patch).eq("id", alert.id);
            }
          }
        }

        if (altStatus?.open) {
          bookingStatus = altStatus;
          platform = altSource === "district" ? "District" : "BookMyShow";
        }
      }

      // Self-explaining waiting note: both sides were checked, so report what
      // each one said instead of a bare "booking not open yet".
      const primaryLabel = primaryIsDistrict ? "District" : "BookMyShow";
      const altLabel = primaryIsDistrict ? "BookMyShow" : "District";
      const plainNote = (s: any, fallback: string) => {
        const n = String(s?.note ?? "").trim();
        if (!n) return fallback;
        // District's raw "district http 400" means nothing for this city
        return n.startsWith("district http") ? "nothing on District for this city" : n;
      };
      const waitingNote =
        !bookingStatus.open && altStatus
          ? `${primaryLabel}: ${plainNote(primaryStatus, "checking")} · ${altLabel}: ${plainNote(altStatus, "checking")}`
          : (bookingStatus.note ? plainNote(bookingStatus, "checking") : null);

      if (deadline.aborted && !bookingStatus.open) return;

      // A provider page can contain a date selector for the requested day
      // even when the actual sessions were served for another day.
      if (bookingStatus.open && alert.target_date &&
          bookingStatus.showDate !== String(alert.target_date).replace(/-/g, "")) {
        checks.push({ id: alert.id, note: "No verified showtime on the selected date." });
        checkedCount++;
        return;
      }
      if (bookingStatus.open) {
        const dateCode = String(bookingStatus.showDate ?? "");
        const showDate = dateCode.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
        const districtId = bookingStatus.districtId;
        let matchingShows = "";
        if (platform === "BookMyShow" && bookingStatus.seatUrl) {
          const { status, data: available, redirectLocation } = await seatPageCache.read(
            bookingStatus.seatUrl,
            { accept: "text/html" },
            async (response) => {
              await response.body?.cancel().catch(() => {});
              return response.url === bookingStatus.seatUrl && response.status === 200 &&
                (response.headers.get("content-type") ?? "").includes("text/html");
            },
            AbortSignal.any([deadline, AbortSignal.timeout(1500)]),
          );
          if (status !== 404 && status !== 410 && bmsSeatRedirectMatches(bookingStatus.seatUrl, redirectLocation ?? null)) {
            matchingShows = `\n\n💺 Open this show's seat selection:\n${bookingStatus.seatUrl}\n` +
              (available ? "Check current seat availability on BookMyShow." : "If the seat link does not open, use the showtimes link above.");
          }
        }
        if (platform === "District" && /^MV\d+$/i.test(String(districtId ?? "")) && showDate) {
          const url = new URL(`/movies/district/${districtId}`, siteOrigin());
          url.searchParams.set("city_code", alert.city_code);
          url.searchParams.set("slug", bookingStatus.movieSlug || "");
          url.searchParams.set("date", showDate);
          if (alert.language) url.searchParams.set("language", alert.language);
          if (alert.time_window) url.searchParams.set("time_window", alert.time_window);
          matchingShows = `\n\n🎬 View matching showtimes and seats:\n${url.href}`;
        }
        const theaterDisplay = bookingStatus.theaterName || alert.theater_name || "All Theaters";
        const alertMsg =
          `🚨 TICKETS OPEN NOW! 🚨\n\n` +
          `🎬 ${alert.movie_title}\n` +
          `🎭 Theater: ${theaterDisplay}\n` +
          `📍 City: ${alert.city_name || alert.city_code}\n` +
          (alert.language ? `🗣️ Language: ${alert.language}\n` : "") +
          (showDate ? `📅 Show date: ${showDate}\n` : "") +
          (bookingStatus.showTime ? `🕒 Showtime: ${bookingStatus.showTime} IST\n` : "") +
          `🎟️ Platform: ${platform}\n\n` +
          `👉 ${platform === "District" ? "Open District" : "Open BookMyShow showtimes"}:\n${bookingStatus.bookableUrl || "Check platform app/website"}` +
          matchingShows;
        const { data, error } = await supabaseAdmin.rpc("scanner_enqueue_booking", {
          p_alert_id: alert.id, p_platform: platform, p_message: alertMsg,
        });
        if (error) throw error;
        checkedCount++;
        if (data) queuedCount++;
        return;
      }

      checks.push({ id: alert.id, note: waitingNote });
      checkedCount++;

      if (results.length < 50) results.push({
        id: alert.id,
        movie: alert.movie_title,
        theater: alert.theater_name || null,
        status: "watching",
        note: waitingNote,
      });
    };

    try {
      while (!deadline.aborted) {
        const { data: batch, error } = await supabaseAdmin.rpc("scanner_due_alerts", {
          p_before: scanStarted, p_limit: scheduled ? 250 : 8, p_user_id: manualUserId,
        });
        if (error) throw error;
        if (!batch?.length) break;
        let cursor = 0;
        const workers = Array.from({ length: Math.min(8, batch.length) }, async () => {
          while (!deadline.aborted && cursor < batch.length) {
            const alert = batch[cursor++];
            try {
              await processAlert(alert);
            } catch (error: any) {
              scanErrors++;
              console.error("Alert scan failed", alert.id, error?.code);
              // Move this row behind unprocessed alerts even when a check fails.
              checks.push({ id: alert.id, note: "Temporary scanner error. Will retry." });
            }
          }
        });
        await Promise.all(workers);
        if (checks.length) {
          const { error: markError } = await supabaseAdmin.rpc("scanner_mark_checked", { p_checks: checks });
          if (markError) throw markError;
          checks.length = 0;
        }
        if (!scheduled || batch.length < 250) break;
      }
    } finally {
      scanning = false;
      await Promise.all([delivery, emailDelivery, paymentRecovery]);
    }
    const deliveryStats = await delivery;
    const currentMetrics = providerCache.metrics();

    return new Response(
      JSON.stringify({
        ok: true,
        checked: checkedCount,
        notified: deliveryStats.notified,
        emails_accepted: await emailDelivery,
        queued: queuedCount,
        payments_recovered: await paymentRecovery,
        delivery_throttled: deliveryStats.throttled,
        delivery_error: deliveryStats.error,
        scan_errors: scanErrors,
        scan_budget_exhausted: deadline.aborted,
        provider_requests: currentMetrics.provider_requests - metricsBefore.provider_requests,
        cache_hits: currentMetrics.cache_hits - metricsBefore.cache_hits,
        tookMs: Date.now() - startedAt,
        results,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || "Check alerts error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } finally {
    if (lockOwner && admin) {
      try {
        await admin.rpc("scanner_unlock", { p_owner: lockOwner, p_ms: Date.now() - startedAt });
      } catch (_) {
        /* the heartbeat self-expires anyway */
      }
    }
  }
});
