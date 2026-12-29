import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { filmInfo } from "./parse.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36";
const FRESH_MS = 6 * 3600_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => null);
    const wanted = new Map<string, string>();
    for (const film of Array.isArray(body?.films) ? body.films.slice(0, 12) : []) {
      const slug = String(film?.slug ?? "");
      if (/^MV\d{1,9}$/.test(String(film?.id)) && /^[a-z0-9-]{1,120}$/.test(slug)) wanted.set(film.id, slug);
    }
    if (!wanted.size) return json({ films: {} });

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: saved } = await admin.from("film_info").select("id, info, fetched_at").in("id", [...wanted.keys()]);
    const films: Record<string, unknown> = {};
    const stale: string[] = [];
    for (const row of saved ?? []) films[row.id] = row.info;
    for (const id of wanted.keys()) {
      const row = saved?.find((item) => item.id === id);
      if (!row || Date.now() - Date.parse(row.fetched_at) > FRESH_MS) stale.push(id);
    }

    const rows: unknown[] = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let id; (id = stale.shift());) {
        try {
          const response = await fetch(`https://www.district.in/movies/${wanted.get(id)}-movie-tickets-${id}`, {
            headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(9000),
          });
          const info = response.ok ? filmInfo(await response.text(), id) : null;
          if (info) {
            films[id] = info;
            rows.push({ id, info, fetched_at: new Date().toISOString() });
          }
        } catch { /* Keep any saved copy; the next visit tries again. */ }
      }
    }));
    if (rows.length) {
      const { error } = await admin.from("film_info").upsert(rows);
      if (error) console.error("film_info save failed", error.message);
    }
    return json({ films });
  } catch (error) {
    console.error("film-info failed", error);
    return json({ error: "Film details are unavailable." }, 500);
  }
});
