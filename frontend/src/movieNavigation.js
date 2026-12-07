export const movieSlug = (title) => String(title ?? '').toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function openMovie(navigate, city, movie, options) {
  const slug = movie.slug || movieSlug(movie.title) || movie.source_movie_id;
  navigate('/movies/' + encodeURIComponent(city) + '/' + encodeURIComponent(slug), { ...options, state: { movie } });
}

export function matchMovie(list, slug, id = '') {
  return list.find((movie) => id && [movie.source_movie_id, movie.alt_movie_id].includes(id))
    || list.find((movie) => [movie.slug, movie.alt_slug, movieSlug(movie.title)].includes(slug));
}

export function venueKey(name, city) {
  const clean = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  let key = clean(name);
  const suffix = clean(city);
  if (suffix && key.endsWith(' ' + suffix)) key = key.slice(0, -suffix.length - 1);
  key = key.replace(/\b(?:a c|ac|[248]k|dolby(?: atmos| audio)?|rgb laser|laser projection|air conditioned)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (suffix === 'coimbatore') {
    const aliases = {
      'inox prozone mall sathy road': 'inox prozone mall',
      'cinepolis fun cinema republic mall peelamedu': 'cinepolis fun republic mall',
      'pvr brookefields mall krishnaswamy road': 'pvr brookefields mall',
    };
    key = aliases[key] || key;
  }
  return key;
}
