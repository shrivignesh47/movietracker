export const FRESH_MS = 60_000;
/** After this age visitors are told the map is old. */
export const STALE_MS = 120_000;
/** Seat counts older than this are worse than no map. */
export const KEEP_MS = 3 * 3600_000;
const WAIT_STEP_MS = 700;
const WAIT_STEPS = 11;

export type SavedMap = { layout: any; fetched_at: string | null; loading: boolean } | null;
export type SeatMapStore = {
  read(key: string): Promise<SavedMap>;
  /** True when this request should load the map; false when another one is, or did just now. */
  claim(key: string): Promise<boolean>;
  save(key: string, layout: unknown): Promise<void>;
  release(key: string): Promise<void>;
};

/** One visitor loads a show's map; everyone else within the minute shares it. */
export async function sharedSeatMap(
  store: SeatMapStore,
  key: string,
  load: () => Promise<any>,
  { now = Date.now, wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) } = {},
) {
  const age = (saved: SavedMap) => saved?.layout && saved.fetched_at ? now() - Date.parse(saved.fetched_at) : Infinity;
  const usable = (saved: SavedMap) => {
    const old = age(saved);
    if (old > KEEP_MS) return null;
    return old > STALE_MS ? { ...saved!.layout, stale: true } : saved!.layout;
  };

  let saved: SavedMap;
  try {
    saved = await store.read(key);
    if (age(saved) < FRESH_MS) return saved!.layout;
    if (!await store.claim(key)) {
      // A first map is on its way to someone else: wait for it rather than ask twice.
      for (let step = 0; step < WAIT_STEPS && !usable(saved); step++) {
        saved = await store.read(key);
        if (!saved?.loading) break;
        if (!usable(saved)) await wait(WAIT_STEP_MS);
      }
      return usable(saved);
    }
  } catch (error) {
    // Sharing is an improvement, not a requirement.
    console.error("Seat map sharing is unavailable", error);
    return load();
  }

  const layout = await load().catch((error) => {
    console.warn("Seat map feed failed", String(error));
    return null;
  });
  try {
    if (layout) await store.save(key, layout);
    else await store.release(key);
  } catch (error) {
    console.error("Seat map was not saved", error);
  }
  return layout ?? usable(saved);
}
