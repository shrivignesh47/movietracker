import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

async function fetchBmsRegions(): Promise<BmsRegion[] | null> {
  if (bmsRegionCache && Date.now() - bmsRegionCache.at < BMS_REGION_TTL) return bmsRegionCache.regions;
  try {
    const res = await fetch("https://in.bookmyshow.com/api/explore/v1/discover/regions", {
      headers: bmsHeaders("application/json"),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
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

async function bmsFetchPage(regionSlug: string, movieSlug: string, et: string, dateCode: string) {
  const url = `https://in.bookmyshow.com/movies/${regionSlug}/${movieSlug}/buytickets/${et}/${dateCode}`;
  try {
    const res = await fetch(url, {
      headers: bmsHeaders("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"),
      signal: AbortSignal.timeout(25000),
    });
    const body = res.status === 200 ? await res.text() : "";
    return { status: res.status, body, state: body ? extractInitialState(body) : null, url };
  } catch {
    return { status: 0, body: "", state: null, url };
  }
}

function bmsDynamicData(state: any): any | null {
  const queries = state?.showtimesFunctionalApi?.queries ?? {};
  const key = Object.keys(queries).find((k) => k.startsWith("fetchPrimaryDynamic"));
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
function bmsVenuesOf(data: any, language?: string | null): { name: string; sessions: number }[] {
  const out: { name: string; sessions: number }[] = [];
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
        let sessions = 0;
        for (const sec of c?.showtimesSections ?? []) {
          for (const s of sec?.showtimes ?? []) {
            const sid = String(s?.additionalData?.sessionId ?? "");
            if (!sid) continue;
            if (want) {
              const widgets = s?.customGestureCTA?.additionalData?.bottomSheetData?.widgets ?? [];
              const fmt = widgets.find((x: any) => x?.layoutId === "format-container")?.variableData?.format;
              const lang = bmsLanguageOf(fmt).toLowerCase();
              if (lang && lang !== want) continue;
            }
            sessions++;
          }
        }
        out.push({ name: String(name), sessions });
      }
    }
  }
  return out;
}

/** Resolve ET + slug + poster from the city listing (by ET or by title). */
async function bmsResolveMovie(region: BmsRegion, et: string | null, title: string | null) {
  const urls = [
    `https://in.bookmyshow.com/api/explore/v1/discover/movies?city=${encodeURIComponent(region.slug)}&region=${encodeURIComponent(region.code)}`,
    `https://in.bookmyshow.com/api/explore/v1/discover/home/${encodeURIComponent(region.slug)}?region=${encodeURIComponent(region.code)}&embedded=true&lat=${region.lat}&lon=${region.lng}`,
  ];
  const wantEt = et ? et.toUpperCase() : null;
  const wantTitle = title ? bmsNorm(title) : null;
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: bmsHeaders("application/json"), signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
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

/**
 * BookMyShow booking-open check.
 * Walks every date chip BMS offers (today + next days) because advance
 * bookings can open for a future date while today has no shows yet.
 */
async function checkBookMyShow(alert: any) {
  const regions = await fetchBmsRegions();
  if (!regions) return { open: false, note: "bms regions unavailable" };

  const region = resolveBmsRegion(regions, String(alert.city_code ?? ""));
  if (!region) return { open: false, note: `bms does not cover ${alert.city_code}` };

  let et = String(alert.source_movie_id ?? "").trim().toUpperCase();
  if (!/^ET\d+$/.test(et)) et = "";
  let slug = String(alert.slug ?? "").trim();
  const neededResolve = !et || !slug;

  if (neededResolve) {
    const found = await bmsResolveMovie(region, et || null, alert.movie_title);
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

  const first = await bmsFetchPage(region.slug, slug, et, targetDate ?? todayCode);
  if (first.status === 404 || !first.state) return { open: false, note: "bms page not found" };
  const firstData = bmsDynamicData(first.state);
  if (!firstData) return { open: false, note: "no showtimes payload" };

  const chips = bmsChipsOf(firstData);
  // A chosen show date narrows the check to that date; otherwise walk every
  // date chip BMS offers (today + next days) because advance bookings can
  // open for a future date while today has no shows yet.
  const dates = targetDate
    ? [targetDate]
    : [...new Set([todayCode, ...chips])].sort().slice(0, 4);

  const bookableUrl = `https://in.bookmyshow.com/movies/${region.slug}/${slug}/${et}`;
  let firstVenueName: string | null = null;

  for (const dateCode of dates) {
    let data = firstData;
    if (dateCode !== (targetDate ?? todayCode)) {
      const page = await bmsFetchPage(region.slug, slug, et, dateCode);
      if (page.status === 404 || !page.state) continue;
      data = bmsDynamicData(page.state);
      if (!data) continue;
    }
    const venues = bmsVenuesOf(data, language).filter((v) => v.sessions > 0);
    if (!venues.length) continue;
    if (!firstVenueName) firstVenueName = venues[0].name;

    if (!target) {
      return { open: true, theaterName: venues[0].name, bookableUrl, ...resolved };
    }
    const match = venues.find((v) => theaterMatches(v.name, target));
    if (match) return { open: true, theaterName: match.name, bookableUrl, ...resolved };
  }

  return { open: false, note: firstVenueName ? "target theater not on sale yet" : "booking not open yet", ...resolved };
}

// ---------------------------------------------------------------------------
// District booking-open check
// ---------------------------------------------------------------------------
async function checkDistrict(alert: any) {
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

    const res = await fetch(`https://www.district.in/gw/consumer/movies/v5/movie?${q}`, {
      headers: {
        accept: "*/*",
        api_source: "district",
        "x-app-type": "ed_mweb",
        "x-guest-token": guestToken(),
        "user-agent": UA,
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 204 || res.status === 400 || !res.ok) {
      return { open: false, note: `district http ${res.status}` };
    }

    const data = await res.json().catch(() => null);
    const cinemas = [
      ...(Array.isArray(data?.pageData?.nearbyCinemas) ? data.pageData.nearbyCinemas : []),
      ...(Array.isArray(data?.pageData?.farCinemas) ? data.pageData.farCinemas : []),
    ];
    if (!cinemas.length) return { open: false, note: "no cinemas listed" };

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

    let firstVenueName: string | null = null;

    for (const c of cinemas) {
      const name = String(c?.cinemaInfo?.name || "Unknown theatre");
      const sessions = (Array.isArray(c?.sessions) ? c.sessions : []).filter((s: any) => {
        if (!language) return true;
        const key = String(s?.mcd ?? "").toLowerCase();
        if (!key) return true;
        const title = langMap.get(key);
        if (!title) return true;
        return title === language;
      });
      if (!sessions.length) continue;
      if (!firstVenueName) firstVenueName = name;
      if (!target || theaterMatches(name, target)) {
        return {
          open: true,
          theaterName: name,
          bookableUrl: `https://www.district.in/movies/${data?.meta?.movie?.slug || "movie"}-tickets-MV${contentId}`,
        };
      }
    }
    return { open: false, note: firstVenueName ? "target theater not on sale yet" : "booking not open yet" };
  } catch {
    return { open: false, note: "district check failed" };
  }
}

async function sendTelegramAlert(botToken: string, chatId: number | string, text: string) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "Markdown",
        disable_web_page_preview: false,
      }),
    });
    return await res.json();
  } catch (e) {
    console.error("sendTelegramAlert error:", e);
    return null;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Access: cron scheduler (x-cron-secret) or a signed-in user JWT.
    const cronSecret = Deno.env.get("CRON_SECRET");
    const cronHeader = req.headers.get("x-cron-secret");
    let authorized = !!cronSecret && cronHeader === cronSecret;
    if (!authorized) {
      const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
      if (token) {
        const probe = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        const { data } = await probe.auth.getUser(token);
        authorized = !!data?.user;
      }
    }
    if (!authorized) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // All active alerts + profile chat id (telegram_links has no direct FK
    // from alerts, so it is looked up per user below).
    const { data: activeAlerts, error } = await supabaseAdmin
      .from("alerts")
      .select("*, profile:profiles(telegram_chat_id, telegram_username)")
      .eq("is_active", true);

    if (error) throw error;

    let checkedCount = 0;
    let notifiedCount = 0;
    const results: any[] = [];

    for (const alert of activeAlerts || []) {
      checkedCount++;
      let chatId =
        alert.telegram_chat_id ||
        (alert.profile as any)?.telegram_chat_id;
      if (!chatId && alert.user_id) {
        const { data: link } = await supabaseAdmin
          .from("telegram_links")
          .select("telegram_chat_id")
          .eq("user_id", alert.user_id)
          .maybeSingle();
        chatId = link?.telegram_chat_id ?? null;
      }

      const primaryIsDistrict = alert.source === "district";
      const primaryStatus: any = primaryIsDistrict
        ? await checkDistrict(alert)
        : await checkBookMyShow(alert);
      let bookingStatus = primaryStatus;
      let platform = primaryIsDistrict ? "District" : "BookMyShow";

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

      // The alert can carry the same movie's id on the other platform —
      // bookings sometimes open there first, so check it too before giving up.
      if (!bookingStatus.open && alert.alt_source_movie_id) {
        const altAlert = {
          ...alert,
          source: primaryIsDistrict ? "bookmyshow" : "district",
          source_movie_id: alert.alt_source_movie_id,
        };
        const alt = altAlert.source === "district"
          ? await checkDistrict(altAlert)
          : await checkBookMyShow(altAlert);
        if (alt.open) {
          bookingStatus = alt;
          platform = altAlert.source === "district" ? "District" : "BookMyShow";
        }
      }

      const nowIso = new Date().toISOString();

      if (bookingStatus.open) {
        // One notification per alert (booking-open is a one-shot event).
        if (alert.status !== "triggered") {
          if (botToken && chatId) {
            const theaterDisplay = bookingStatus.theaterName || alert.theater_name || "All Theaters";
            const alertMsg =
              `🚨 *TICKETS OPEN NOW!* 🚨\n\n` +
              `🎬 *${alert.movie_title}*\n` +
              `🎭 Theater: *${theaterDisplay}*\n` +
              `📍 City: *${alert.city_name || alert.city_code}*\n` +
              (alert.language ? `🗣️ Language: *${alert.language}*\n` : "") +
              (alert.target_date ? `📅 Show date: *${alert.target_date}*\n` : "") +
              `🎟️ Platform: *${platform}*\n` +
              `⚡ Status: *Bookings are officially open!*\n\n` +
              `👉 *Book your seats immediately:*\n${bookingStatus.bookableUrl || "Check platform app/website"}`;

            const sent = await sendTelegramAlert(botToken, chatId, alertMsg);
            if (sent?.ok) notifiedCount++;
          }

          await supabaseAdmin
            .from("alerts")
            .update({
              status: "triggered",
              last_notified_at: nowIso,
              last_checked_at: nowIso,
              last_check_note: null,
            })
            .eq("id", alert.id);

          results.push({
            id: alert.id,
            movie: alert.movie_title,
            theater: alert.theater_name || null,
            status: "triggered",
            notified: !!(botToken && chatId),
          });
        } else {
          await supabaseAdmin.from("alerts").update({ last_checked_at: nowIso, last_check_note: null }).eq("id", alert.id);
          results.push({ id: alert.id, movie: alert.movie_title, status: "already_triggered" });
        }
        continue;
      }

      // Not open yet: keep watching, remember when we last checked and why
      // it's still waiting (surfaced on the Alerts page). Triggered alerts are
      // one-shot — they never go back to "waiting", so they carry no note.
      await supabaseAdmin
        .from("alerts")
        .update({
          last_checked_at: nowIso,
          last_check_note: alert.status === "triggered" ? null : (bookingStatus.note ?? null),
        })
        .eq("id", alert.id);

      results.push({
        id: alert.id,
        movie: alert.movie_title,
        theater: alert.theater_name || null,
        status: "watching",
        note: bookingStatus.note ?? null,
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        checked: checkedCount,
        notified: notifiedCount,
        results,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || "Check alerts error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
