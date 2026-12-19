type Snapshot = { status: number; data: unknown; redirectLocation?: string | null };
type Entry = { expiresAt: number; result: Promise<Snapshot> };

export function createProviderCache(request: typeof fetch = fetch, now = Date.now) {
  const entries = new Map<string, Entry>();
  const cooldown = new Map<string, number>();
  const activeByHost = new Map<string, Set<Promise<Snapshot>>>();
  let hits = 0;
  let requests = 0;

  async function read<T>(url: string, headers: HeadersInit, parse: (response: Response) => Promise<T>, deadline?: AbortSignal) {
    const hit = entries.get(url);
    if (hit && hit.expiresAt > now()) {
      hits++;
      return await hit.result as { status: number; data: T | null; redirectLocation?: string | null };
    }
    const host = new URL(url).hostname;
    if (deadline?.aborted) return { status: 0, data: null };
    if ((cooldown.get(host) ?? 0) > now()) return { status: 503, data: null };

    if (entries.size >= 96) {
      for (const [key, value] of entries) {
        if (value.expiresAt !== Infinity) {
          entries.delete(key);
          break;
        }
      }
    }
    const entry: Entry = {
      expiresAt: Infinity,
      result: (async () => {
        const active = activeByHost.get(host) ?? new Set<Promise<Snapshot>>();
        activeByHost.set(host, active);
        while (active.size >= 4 && !deadline?.aborted) await Promise.race(active);
        if (deadline?.aborted || (cooldown.get(host) ?? 0) > now()) return { status: 503, data: null };
        requests++;
        const running = (async () => {
          try {
            const timeout = AbortSignal.timeout(6500);
            const signal = deadline ? AbortSignal.any([timeout, deadline]) : timeout;
            const response = await request(url, { headers, signal });
            if (response.status === 429 || response.status >= 500) {
              const header = response.headers.get("Retry-After");
              const delay = header ? (Number(header) * 1000 || Date.parse(header) - now()) : 0;
              cooldown.set(host, now() + Math.max(5000, Math.min(120000, delay || 0)));
            }
            return {
              status: response.status,
              data: response.ok ? await parse(response) : null,
              redirectLocation: response.status >= 300 && response.status < 400 ? response.headers.get("location") : null,
            };
          } catch {
            return { status: 0, data: null };
          }
        })();
        active.add(running);
        try {
          return await running;
        } finally {
          active.delete(running);
        }
      })(),
    };
    entries.set(url, entry);
    const result = await entry.result;
    entry.expiresAt = now() + (result.status === 200 && result.data != null ? 50000 : 5000);
    return result as { status: number; data: T | null; redirectLocation?: string | null };
  }

  return { read, metrics: () => ({ provider_requests: requests, cache_hits: hits }) };
}
