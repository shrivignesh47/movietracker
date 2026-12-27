import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, Film, LocateFixed, MapPin, Search, SlidersHorizontal } from 'lucide-react';
import { movies } from '../api';
import CitySearch from './CitySearch';

const cityKey = 'movietracker:browse-city';
const defaultCity = { code: 'coimbatore', name: 'Coimbatore' };
export const getBrowseCity = () => savedCity() || defaultCity;
const nearbyCities = [
  ['coimbatore', 'Coimbatore', 11.02, 76.96],
  ['chennai', 'Chennai', 13.08, 80.27],
  ['bengaluru', 'Bengaluru', 12.97, 77.59],
  ['hyderabad', 'Hyderabad', 17.39, 78.49],
  ['mumbai', 'Mumbai', 19.08, 72.88],
  ['new-delhi', 'Delhi', 28.61, 77.21],
  ['pune', 'Pune', 18.52, 73.86],
  ['kolkata', 'Kolkata', 22.57, 88.36],
  ['kochi', 'Kochi', 9.93, 76.27],
  ['madurai', 'Madurai', 9.93, 78.12],
  ['salem', 'Salem', 11.66, 78.15],
  ['trichy', 'Tiruchirappalli', 10.79, 78.69],
  ['tiruppur', 'Tiruppur', 11.11, 77.34],
  ['ahmedabad', 'Ahmedabad', 23.02, 72.57],
];
const pageSize = 5;
const portrait = 'https://assets-in.bmscdn.com/iedb/movies/images/mobile/thumbnail/xlarge/makkal-kaavalan-et00519986-1796282982.jpg';

function savedCity() {
  try {
    const city = JSON.parse(localStorage.getItem(cityKey));
    return city && typeof city.code === 'string' && city.code && typeof city.name === 'string' && city.name ? city : null;
  } catch { return null; }
}

function nearestCity({ latitude, longitude }) {
  const radians = Math.PI / 180;
  let closest = null;
  let distance = 80;
  for (const [code, name, lat, lng] of nearbyCities) {
    const a = Math.sin((lat - latitude) * radians / 2) ** 2 +
      Math.cos(latitude * radians) * Math.cos(lat * radians) * Math.sin((lng - longitude) * radians / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
    if (km < distance) {
      distance = km;
      closest = { code, name };
    }
  }
  return closest;
}

function tags(value) {
  return String(value || '').split(/[,|/]+/).map((tag) => tag.trim()).filter(Boolean);
}

function moviePath(cityCode, movie) {
  const query = new URLSearchParams({ city_code: cityCode, slug: movie.slug || '' });
  if (movie.alt_movie_id) {
    query.set('alt_id', movie.alt_movie_id);
    query.set('alt_slug', movie.alt_slug || '');
  }
  return '/movies/' + encodeURIComponent(movie.source) + '/' + encodeURIComponent(movie.source_movie_id) + '?' + query;
}

export default function TrackerSection({ onCatalogue }) {
  const navigate = useNavigate();
  const [city, setCity] = useState(getBrowseCity);
  const [cityOpen, setCityOpen] = useState(false);
  const [locationStatus, setLocationStatus] = useState('');
  const detection = useRef(0);
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [release, setRelease] = useState('all');
  const [selectedTags, setSelectedTags] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [limit, setLimit] = useState(pageSize);

  const selectCity = useCallback((code, name) => {
    if (!code || !name) return;
    detection.current += 1;
    const next = { code, name };
    setCity(next);
    setCityOpen(false);
    setLocationStatus('');
    setSelectedTags({});
    setLimit(pageSize);
    try { localStorage.setItem(cityKey, JSON.stringify(next)); } catch { /* browsing still works */ }
  }, []);

  const locate = useCallback((quiet = false) => {
    if (!navigator.geolocation) {
      if (!quiet) setLocationStatus('Location is unavailable. Search for your city.');
      return;
    }
    const request = ++detection.current;
    if (!quiet) setLocationStatus('Finding your city…');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (request !== detection.current) return;
      const nearby = nearestCity(coords);
      if (nearby) selectCity(nearby.code, nearby.name);
      else if (!quiet) setLocationStatus('We couldn’t match your location to a supported nearby city. Choose your city below.');
    }, (error) => {
      if (request !== detection.current || quiet) return;
      setLocationStatus(error.code === 1
        ? 'Location access is blocked. Allow it in your browser’s site settings, or choose a city below.'
        : 'Your device couldn’t find your location. Try again or choose a city below.');
    }, { timeout: 7000, maximumAge: 300000 });
  }, [selectCity]);

  useEffect(() => {
    if (savedCity()) return;
    let active = true;
    const initialRequest = detection.current;
    navigator.permissions?.query({ name: 'geolocation' }).then(({ state }) => {
      if (active && state === 'granted' && detection.current === initialRequest) locate(true);
    }).catch(() => {});
    return () => { active = false; detection.current += 1; };
  }, [locate]);

  useEffect(() => {
    let active = true;
    movies('both', city.code).then(({ data, error }) => {
      if (!active) return;
      setResult({ city: city.code, retry, list: Array.isArray(data?.movies) ? data.movies : [],
        failed: Boolean(error || data?.blocked) && !data?.movies?.length });
    }).catch(() => {
      if (active) setResult({ city: city.code, retry, list: [], failed: true });
    });
    return () => { active = false; };
  }, [city.code, retry]);

  const current = result?.city === city.code && result.retry === retry ? result : null;
  useEffect(() => {
    onCatalogue?.({ city, list: current?.list });
  }, [onCatalogue, city, current]);
  const catalogue = useMemo(() => (current?.list || []).filter((movie) =>
    release === 'all' || (release === 'upcoming' ? movie.release_status === 'upcoming' : movie.release_status !== 'upcoming')),
  [current, release]);
  const filters = useMemo(() => [['Language', 'language'], ['Genre', 'genre']].map(([label, field]) => ({
    label, field, options: [...new Map(catalogue.flatMap((movie) => tags(movie[field])).sort()
      .map((tag) => [tag.toLowerCase(), tag])).values()],
  })), [catalogue]);
  const search = query.trim().toLowerCase();
  const selections = Object.entries(selectedTags).filter(([, tag]) => tag);
  const visible = catalogue.filter((movie) => selections.every(([field, value]) => tags(movie[field])
    .some((tag) => tag.toLowerCase() === value.toLowerCase())) &&
    (!search || movie.title?.toLowerCase().includes(search)));

  return (
    <section id="tracker" className="mx-auto max-w-7xl scroll-mt-24 px-4 pb-8 pt-8 md:pt-12" aria-labelledby="browse-movies-heading">
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap gap-2" aria-label="Release status">
          {[['all', 'All movies'], ['now', 'In cinemas'], ['upcoming', 'Upcoming']].map(([key, label]) =>
            <button key={key} type="button" aria-pressed={release === key} onClick={() => { setRelease(key); setSelectedTags({}); setLimit(pageSize); }}
              className={'rounded-xl border px-3 py-2 text-sm font-semibold ' + (release === key ? 'border-accent-500/40 bg-accent-500/15 text-white' : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10')}>
              {label}
            </button>)}
        </div>
        <div className="sm:relative">
          <button type="button" aria-expanded={cityOpen} aria-controls="browse-city-picker" onClick={() => setCityOpen(!cityOpen)} className="btn-outline gap-2 px-3 py-2 text-sm">
            <MapPin size={16} className="text-accent-300" /> {city.name} <ChevronDown size={15} />
          </button>
          {cityOpen && <div id="browse-city-picker" className="absolute inset-x-0 top-full z-30 mt-2 rounded-2xl border border-white/15 bg-[#17171e] p-3 shadow-xl sm:left-auto sm:right-0 sm:w-72">
            <CitySearch source="both" value="" onChange={selectCity} placeholder="Search city" />
            <button type="button" onClick={() => locate()} className="mt-3 flex items-center gap-2 px-2 py-1 text-sm font-semibold text-accent-300"><LocateFixed size={16} /> Use my location</button>
            {locationStatus && <p role="status" className="mt-2 px-2 text-xs text-white/70">{locationStatus}</p>}
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/10 pt-3" aria-label="Popular cities">
              {nearbyCities.slice(0, 6).map(([code, name]) => <button key={code} type="button"
                onClick={() => selectCity(code, name)} className="rounded-lg border border-white/15 px-2 py-1 text-xs hover:border-accent-400">
                {name}
              </button>)}
            </div>
          </div>}
        </div>
      </div>
      <div className="mb-5 mt-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h2 id="browse-movies-heading" className="font-display text-3xl font-black tracking-tight sm:text-5xl">
          Movies in <span className="text-accent-300">{city.name}</span>
        </h2>
        <label className="relative block w-full sm:max-w-xs">
          <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/45" />
          <input type="search" aria-label="Search movies" placeholder="Search movies" value={query}
            onChange={(event) => { setQuery(event.target.value); setLimit(pageSize); }} className="glass-input rounded-full pl-11" />
        </label>
      </div>
      {filters.some(({ options }) => options.length) && <div className="mb-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-outline px-3 py-2 text-sm" aria-expanded={filtersOpen}
            aria-controls="movie-filter-options" onClick={() => setFiltersOpen(!filtersOpen)}>
            <SlidersHorizontal size={15} /> Language & genre <ChevronDown size={15} />
          </button>
          {selections.map(([field, value]) => <button key={field} type="button" className="rounded-full border border-accent-500/40 px-3 py-1.5 text-sm text-accent-300"
            onClick={() => { setSelectedTags((current) => ({ ...current, [field]: '' })); setLimit(pageSize); }}
            aria-label={'Clear ' + value + ' filter'}>{value} ×</button>)}
        </div>
        {filtersOpen && <div id="movie-filter-options" className="glass-panel grid gap-3 p-4 sm:grid-cols-2">
          {filters.map(({ label, field, options }) => <label key={field} className="text-sm font-semibold text-white/80">
            {label}
            <select aria-label={label} className="glass-input mt-1" value={selectedTags[field] || ''}
              onChange={(event) => { const tag = event.target.value; setSelectedTags((current) => ({ ...current, [field]: tag })); setLimit(pageSize); }}>
              <option value="">All {label.toLowerCase()}s</option>
              {options.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
            </select>
          </label>)}
        </div>}
      </div>}
      {!current ? <p role="status" className="glass-panel p-7 text-sm text-white/65">Loading movies in {city.name}…</p> :
        current.failed ? <div className="glass-panel p-7 text-sm">Movie listings are temporarily unavailable. <button type="button" onClick={() => setRetry(retry + 1)} className="ml-2 text-accent-300 underline">Retry</button></div> :
        !visible.length ? <p className="glass-panel p-7 text-sm text-white/65">{search || selections.length ? 'No movies match your search.' : 'No movies listed for this selection.'}</p> :
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 md:gap-4 xl:grid-cols-5">
          {visible.slice(0, limit).map((movie) => <BrowseCard key={city.code + ':' + movie.source + ':' + movie.source_movie_id} movie={movie}
            onSelect={() => navigate(moviePath(city.code, movie))} />)}
        </div>}
      {visible.length > limit && <div className="mt-5 flex justify-center">
        <button type="button" className="btn-outline px-4 py-2 text-sm" onClick={() => setLimit(limit + pageSize)}>Show more movies <ChevronDown size={15} /></button>
      </div>}
    </section>
  );
}

function BrowseCard({ movie, onSelect }) {
  const featured = [movie.source_movie_id, movie.alt_movie_id].some((id) => String(id).toUpperCase() === 'ET00519986');
  const poster = featured ? portrait : movie.poster_url;
  return <button type="button" className="group min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035] text-left hover:border-accent-500/50 focus-visible:outline focus-visible:outline-accent-300" onClick={onSelect}>
    <div className="relative flex aspect-[2/3] items-center justify-center overflow-hidden bg-[#15151b]">
      <Film aria-hidden="true" size={34} className="text-white/25" />
      {poster && <img src={poster} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true; }}
        className="absolute inset-0 h-full w-full bg-[#15151b] object-contain" />}
      {movie.censor && <span className="absolute left-2 top-2 rounded-md bg-black/85 px-2 py-1 text-[10px] font-bold">{movie.censor}</span>}
    </div>
    <div className="p-3">
      <h3 className="flex items-start justify-between gap-2 text-sm font-bold group-hover:text-accent-300">{movie.title}<ArrowUpRight className="shrink-0" size={15} /></h3>
      <p className="mt-1 truncate text-xs text-white/60">{[movie.language, movie.genre].filter(Boolean).join(' · ') || (movie.release_status === 'upcoming' ? 'Upcoming' : 'View showtimes')}</p>
    </div>
  </button>;
}
