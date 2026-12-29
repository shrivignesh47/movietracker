import { useEffect, useMemo, useState } from 'react';
import { filmInfo } from './api';

const known = new Map();

/** The District id and slug of a listed film, whichever site it was listed from. */
export function districtFilm(movie) {
  const [id, slug] = String(movie?.source_movie_id).startsWith('MV') ? [movie.source_movie_id, movie.slug]
    : [movie?.alt_movie_id, movie?.alt_slug];
  return /^MV\d+$/.test(id || '') && slug ? { id, slug } : null;
}

/** Critics' ratings, review openings and trailers for these films. Films without any are simply absent. */
export default function useFilmInfo(movies) {
  const [, refresh] = useState(0);
  const key = JSON.stringify(movies.map(districtFilm).filter(Boolean));
  const films = useMemo(() => JSON.parse(key), [key]);
  useEffect(() => {
    let active = true;
    const missing = films.filter(({ id }) => !known.has(id));
    for (let start = 0; start < missing.length; start += 12) {
      const batch = missing.slice(start, start + 12);
      batch.forEach(({ id }) => known.set(id, null));
      filmInfo(batch).then(({ data }) => {
        for (const [id, info] of Object.entries(data?.films ?? {})) known.set(id, info);
        if (active) refresh((value) => value + 1);
      }).catch(() => batch.forEach(({ id }) => known.delete(id)));
    }
    // Another part of the page may already be fetching these.
    const timer = window.setTimeout(() => refresh((value) => value + 1), 4000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [films]);
  return (movie) => known.get(districtFilm(movie)?.id) ?? null;
}
