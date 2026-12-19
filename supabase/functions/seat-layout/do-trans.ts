// BookMyShow seat layout read directly from doTrans.aspx (GETSEATLAYOUT).
// Fallback used when the seats.movie feed has no map for a show, so every
// BookMyShow showtime can still open the existing SeatViewer — no UI change.
// Web APIs only (fetch / WebCrypto / atob), so the Deno edge function and the
// local Node seatfinder service can both import this file.

type Show = { city: string; date: string; venue_code: string; session_id: string; event_code: string };

const DO_TRANS_URL = "https://services-in.bookmyshow.com/doTrans.aspx";
const PRIMARY_URL = "https://in.bookmyshow.com/api/movies-data/seatlayout/v1/primary";
const DEFAULT_BMS_SEAT_KEY = "kYp3s6v9y$B&E)H+MbQeThWmZq4t7w!z";

// Same mapping the seatfinder library uses: 0 = not in layout (skipped).
const SEAT_STATUS: Record<number, string> = { 1: "available", 4: "available", 2: "unavailable" };

type ParsedSeat = { n: string; status: string; areaId: string; areaCode: string; areaName: string; gridIndex: number };
type ParsedRow = { order: number; label: string; areaCode: string; seats: ParsedSeat[]; tokenCount: number; gapBefore: number };

/** base64 -> AES-256-CBC (32-byte key, 16 zero-byte IV, PKCS7) -> utf-8. */
async function decodeStrData(strData: string, keyText: string): Promise<string> {
  if (strData.includes("||")) return strData; // plaintext passthrough
  const binary = atob(strData);
  const encrypted = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) encrypted[i] = binary.charCodeAt(i);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(keyText), "AES-CBC", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, key, encrypted);
  const text = new TextDecoder().decode(plain);
  if (!text.includes("||")) throw new Error("BookMyShow returned an unknown seat layout");
  return text;
}

/** Parse the decoded `<areas>||<rows>` layout into SeatViewer row objects. */
function buildRows(layout: string, prices: Map<string, number> | null) {
  const separator = layout.indexOf("||");
  if (separator < 0) return { rows: [] as any[] };
  const areaSection = layout.slice(0, separator);
  const rowSection = layout.slice(separator + 2);

  const areas = new Map<string, { code: string; name: string }>();
  const nameByCode = new Map<string, string>();
  for (const raw of areaSection.split("|")) {
    const fields = raw.split(":");
    if (fields.length >= 3 && fields[0] && fields[1] && fields[2]) {
      areas.set(fields[1], { code: fields[2], name: fields[0] });
      if (!nameByCode.has(fields[2])) nameByCode.set(fields[2], fields[0]);
    }
  }

  const rows: ParsedRow[] = [];
  let index = 0;
  let pendingWalkway = 0;
  for (const raw of rowSection.split("|")) {
    if (!raw) continue;
    const fields = raw.split(":");
    if (fields.length < 2 || !fields[1]) continue;
    const tokens = fields.slice(2);
    const seats: ParsedSeat[] = [];
    for (let cell = 0; cell < tokens.length; cell++) {
      const parts = tokens[cell].split("+");
      const token = parts[0];
      if (token.length < 2 || !/[0-9]/.test(token[1])) continue;
      const statusCode = Number(token[1]);
      // 0 = empty grid cell. The cell is skipped but still consumes its
      // column, so BookMyShow's walkway cells keep the physical gap between
      // the seat blocks (e.g. seats 1-19 | aisle | 20-28).
      if (!Number.isInteger(statusCode) || statusCode === 0) continue;
      const areaId = token[0];
      const area = areas.get(areaId);
      let number = parts[1] && parts[1] !== "0" && parts[1] !== "00" ? parts[1] : token.slice(2);
      number = number.replace(/^0+(?=\d)/, "");
      seats.push({
        n: number,
        status: SEAT_STATUS[statusCode] ?? "unknown",
        areaId,
        areaCode: area?.code ?? areaId,
        areaName: area?.name ?? "",
        gridIndex: cell,
      });
    }
    if (!seats.length) {
      // BookMyShow marks a walkway row between seat blocks with "-" (every
      // cell empty). Keep it as a gap above the next real row.
      if (fields[1].trim() === "-") pendingWalkway += 1;
      continue;
    }
    if (seats.length > 150) continue;
    const order = Number.parseInt(fields[0], 10);
    rows.push({
      order: Number.isFinite(order) ? order : index,
      label: fields[1],
      areaCode: seats[0].areaCode,
      seats,
      tokenCount: tokens.length,
      gapBefore: pendingWalkway,
    });
    pendingWalkway = 0;
    index += 1;
  }
  if (!rows.length || rows.length > 100) return { rows: [] as any[] };

  // Group by price category, order rows by label, merge split segments of one row
  // (BookMyShow sometimes splits a row across two entries) — same presentation
  // the BMS API Lab layout uses, which matches the site's own canvas.
  const groups: { code: string; rows: ParsedRow[] }[] = [];
  for (const row of rows) {
    let group = groups.find((entry) => entry.code === row.areaCode);
    if (!group) { group = { code: row.areaCode, rows: [] }; groups.push(group); }
    group.rows.push(row);
  }

  const out: any[] = [];
  for (const group of groups) {
    const sorted = [...group.rows].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const merged: ParsedRow[] = [];
    for (const row of sorted) {
      const last = merged[merged.length - 1];
      if (last && last.label === row.label) {
        // A row split across two entries continues the same physical grid:
        // shift the second segment past every cell the first one occupied.
        const offset = last.tokenCount;
        last.seats.push(...row.seats.map((seat) => ({ ...seat, gridIndex: seat.gridIndex + offset })));
        last.tokenCount += row.tokenCount;
        last.gapBefore = Math.max(last.gapBefore, row.gapBefore);
      } else merged.push({ ...row, seats: [...row.seats] });
    }
    for (const row of merged) {
      row.seats.sort((a, b) => a.gridIndex - b.gridIndex);
      out.push({
        label: row.label.slice(0, 20),
        // 0/absent = no walkway above this row; 1+ = that many empty row bands.
        gap_before: row.gapBefore,
        seats: row.seats.slice(0, 150).map((seat) => ({
          label: (seat.n || "?").slice(0, 20),
          // The raw grid index — empty cells (aisles) keep their columns so
          // the viewer draws the same walkways BookMyShow's canvas draws.
          column: seat.gridIndex + 1,
          status: seat.status,
          block: seat.areaId.slice(0, 30),
          section: seat.areaName ? seat.areaName.slice(0, 40) : null,
          price: prices
            ? prices.get("code:" + seat.areaCode) ??
              prices.get("name:" + seat.areaName.trim().toUpperCase()) ?? null
            : null,
        })),
      });
    }
  }
  return { rows: out };
}

/** Category prices for this session from the `primary` endpoint (best effort). */
async function fetchCategoryPrices(show: Show): Promise<Map<string, number> | null> {
  try {
    const url = new URL(PRIMARY_URL);
    url.searchParams.set("eventCode", show.event_code);
    url.searchParams.set("dateCode", show.date.replaceAll("-", ""));
    url.searchParams.set("regionCode", show.city);
    url.searchParams.set("venueCode", show.venue_code);
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
    const times = Array.isArray(data?.showTimes) ? data.showTimes
      : Array.isArray(payload?.showTimes) ? payload.showTimes : [];
    const target = times.find((entry: any) => String(entry?.sessionId) === String(show.session_id));
    const prices = new Map<string, number>();
    for (const category of Array.isArray(target?.categories) ? target.categories : []) {
      const price = Number(category?.curPrice);
      if (!Number.isFinite(price) || price <= 0) continue;
      if (category.areaCatCode) prices.set("code:" + String(category.areaCatCode), price);
      if (category.priceDesc) prices.set("name:" + String(category.priceDesc).trim().toUpperCase(), price);
    }
    return prices.size ? prices : null;
  } catch {
    return null; // prices are optional — the layout still renders without them
  }
}

/**
 * Fetch the live seat layout for a BookMyShow show directly from doTrans.
 * Returns the same shape the SeatViewer already consumes, with the screen on
 * the bottom side, or null when the layout cannot be read.
 */
export async function bmsDoTransLayout(
  show: Show,
  getEnv?: (name: string) => string | undefined,
) {
  try {
    const pricesPromise = fetchCategoryPrices(show);
    const body = new URLSearchParams({
      strAppCode: "WEBV2",
      lngTransactionIdentifier: "0", // read-only layout query, never a transaction
      strCommand: "GETSEATLAYOUT",
      strVenueCode: show.venue_code,
      strParam1: show.session_id,
      strParam2: "WEB",
      strParam3: "",
      strParam4: "",
      strParam5: "Y", // individual seat numbers
      strParam6: "N",
      strParam7: "N",
      strParam8: "",
      strParam9: "",
      strParam10: "",
      strFormat: "json",
    });
    const response = await fetch(DO_TRANS_URL, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://in.bookmyshow.com",
        referer: "https://in.bookmyshow.com/",
        "x-app-code": "WEBV2",
      },
      body,
    });
    if (!response.ok) return null;
    const payload = await response.json();
    const envelope = payload?.BookMyShow ?? payload?.bookmyshow;
    if (!envelope || String(envelope.blnSuccess).toLowerCase() !== "true" ||
        typeof envelope.strData !== "string" || !envelope.strData) return null;
    const keyText = getEnv?.("SEATFINDER_BMS_SEAT_KEY") || DEFAULT_BMS_SEAT_KEY;
    const layout = await decodeStrData(envelope.strData, keyText);
    const prices = await pricesPromise;
    const { rows } = buildRows(layout, prices);
    if (!rows.length) return null;
    return {
      available: true,
      platform: "bookmyshow",
      source: "bms-doTrans",
      city: show.city,
      date: show.date,
      venue_code: show.venue_code,
      session_id: show.session_id,
      event_code: show.event_code,
      snapshot_at: new Date().toISOString(),
      screen_side: "bottom",
      rows,
    };
  } catch {
    return null;
  }
}
