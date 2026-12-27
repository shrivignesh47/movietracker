import { theaters } from './api';
import { showMinutes, todayISO } from './showtimeFilters';

const cache = new Map();
const cacheTime = 5 * 60_000;

export function regionalFeatures(city, catalogue) {
  const date = todayISO();
  const candidates = catalogue.filter((movie) => movie.source_movie_id && movie.is_bookable &&
    movie.release_status !== 'upcoming').sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 6);
  const key = JSON.stringify([city, date, candidates.map((movie) => [movie.source, movie.source_movie_id])]);
  const now = Date.now();
  for (const [cachedKey, entry] of cache) {
    if (entry.expires <= now) cache.delete(cachedKey);
  }
  if (cache.has(key)) return cache.get(key).result;

  const result = Promise.all(candidates.map(async (movie) => {
    try {
      const { data } = await theaters(movie.source, movie.source_movie_id, city, { date, slug: movie.slug });
      const time = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
      const minutes = (Number(time.slice(0, 2)) % 24) * 60 + Number(time.slice(3, 5));
      const shows = (data?.theaters ?? []).flatMap((theatre) => theatre.sessions ?? [])
        .filter((show) => {
          const start = showMinutes(show);
          return (show.date || data.date) === date && Number.isFinite(start) && start >= minutes;
        });
      if (!shows.length) return null;

      // Provider demand labels and limited remaining seats are snapshots.
      // They do not measure the rate of completed bookings.
      const busy = shows.filter(({ availability, avail, total }) =>
        ['filling_fast', 'almost_full'].includes(availability) ||
        (Number.isFinite(avail) && avail > 0 && Number.isFinite(total) && avail / total <= 0.25)).length;
      const rating = Number.isFinite(movie.rating) && movie.rating > 0 && movie.rating <= 10 ? movie.rating : null;
      if (!busy && !rating) return null;
      return {
        ...movie, id: `regional-${movie.source_movie_id}`, regional: true, rating, busy,
        score: busy / shows.length * 0.6 + (rating ?? 0) / 10 * 0.4,
      };
    } catch {
      return null;
    }
  })).then((movies) => movies.filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 3));
  cache.set(key, { expires: now + cacheTime, result });
  return result;
}
