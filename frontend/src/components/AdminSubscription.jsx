import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { movies, settings, supabase } from '../api';
import { availablePackages, featuredMovies } from '../trackerOffers';
import CitySearch from './CitySearch';
import { getBrowseCity } from './TrackerSection';

const movieKey = (movie) => movie.source_movie_id ? `${movie.source}:${movie.source_movie_id}` : '';

function releaseInput(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time + 19800000).toISOString().slice(0, 16) : '';
}

export default function AdminSubscription({ featured = false }) {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [city, setCity] = useState(getBrowseCity);
  const [catalogue, setCatalogue] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!featured) return;
    let active = true;
    const key = city.code;
    movies('both', key).then(({ data }) => {
      if (!active) return;
      const valid = (data?.movies ?? []).filter((movie) => movieKey(movie) && movie.title);
      const options = [...new Map(valid.map((movie) => [movieKey(movie), movie])).values()]
        .sort((a, b) => a.title.localeCompare(b.title));
      setCatalogue({ key, retry, options, failed: Boolean(data?.blocked && !options.length) });
    }).catch(() => {
      if (active) setCatalogue({ key, retry, options: [], failed: true });
    });
    return () => { active = false; };
  }, [featured, city.code, retry]);
  const current = catalogue?.key === city.code && catalogue.retry === retry ? catalogue : null;
  const options = current?.options ?? [];
  useEffect(() => {
    let current = true;
    settings.get().then(({ data, error }) => {
      if (!current) return;
      if (error) setError(true);
      else setConfig({
        entries: featured ? (data.featured_movies ?? featuredMovies).map((movie) => ({
          ...movie, release_at: releaseInput(movie.release_at),
        })) : availablePackages(data),
        featureMode: data.featured_movie_mode ?? 'manual',
        free: data.tracker_free_access === true,
        visible: data.plan_visible !== false,
        booster: (data.tracker_booster_paise ?? 1000) / 100,
        extraMovie: (data.tracker_extra_movie_paise ?? 1000) / 100,
      });
    });
    return () => { current = false; };
  }, [featured]);

  function edit(id, patch) {
    setConfig((previous) => ({ ...previous, entries: previous.entries.map((entry) => entry.id === id ? { ...entry, ...patch } : entry) }));
  }

  function selectMovie(id, key) {
    const movie = options.find((item) => movieKey(item) === key);
    if (!movie) return;
    edit(id, {
      title: movie.title,
      poster_url: movie.poster_url?.startsWith('https://') ? movie.poster_url : '',
      release_at: /^\d{4}-\d{2}-\d{2}$/.test(movie.release_date ?? '') ? `${movie.release_date}T00:00` : '',
      source: movie.source,
      source_movie_id: movie.source_movie_id,
      slug: movie.slug ?? null,
      alt_movie_id: movie.alt_movie_id ?? null,
      alt_slug: movie.alt_slug ?? null,
    });
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const now = new Date().toISOString();
      if (featured) {
        if (config.entries.some((movie) => !movie.title?.trim())) throw new Error('Select a movie for each card.');
        const entries = config.entries.map((movie) => ({
          ...movie, title: movie.title.trim(), poster_url: (movie.poster_url ?? '').trim(),
          release_at: movie.release_at ? new Date(movie.release_at.slice(0, 16) + ':00+05:30').toISOString() : null,
        }));
        if (entries.some(({ poster_url }) => poster_url && new URL(poster_url).protocol !== 'https:')) {
          throw new Error('Use HTTPS poster URLs.');
        }
        const { error } = await supabase.from('settings').upsert([
          { key: 'featured_movies', value: entries, updated_at: now },
          { key: 'featured_movie_mode', value: config.featureMode, updated_at: now },
        ], { onConflict: 'key' });
        if (error) throw error;
      } else {
        if (config.entries.some((entry) => entry.movie_titles?.split(/\r?\n/)
          .some((title) => title.trim() && !/[a-z0-9]/i.test(title)))) {
          throw new Error('Use the catalogue title with at least one English letter or number.');
        }
        const values = {
          tracker_packages: config.entries.map((item) => ({ ...item, name: item.name.trim() })),
          tracker_free_access: config.free,
          tracker_booster_paise: Math.round(Number(config.booster) * 100),
          tracker_extra_movie_paise: Math.round(Number(config.extraMovie) * 100),
          plan_visible: config.visible,
        };
        const { error } = await supabase.from('settings').upsert(
          Object.entries(values).map(([key, value]) => ({ key, value, updated_at: now })), { onConflict: 'key' },
        );
        if (error) throw error;
      }
      toast.success(featured ? 'Featured movies saved' : 'Package settings saved');
    } catch (error) {
      toast.error(error.message || 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  if (!config) return <p role={error ? 'alert' : 'status'}>{error ? 'Could not load settings.' : 'Loading settings…'}</p>;
  return <form className="space-y-4" onSubmit={save}>
    {!featured && <section className="admin-card grid gap-4 p-5 sm:grid-cols-3">
      <div className="space-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={config.free} onChange={(event) => setConfig({ ...config, free: event.target.checked })} />
          Allow free tracking for everyone
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={config.visible} onChange={(event) => setConfig({ ...config, visible: event.target.checked })} />
          Offer new packages
        </label>
      </div>
      <label className="text-sm">One extra tracker, price in ₹
        <input className="glass-input mt-1" type="number" min="1" max="100000" step="0.01" required
          value={config.booster} onChange={(event) => setConfig({ ...config, booster: event.target.value })} />
      </label>
      <label className="text-sm">One extra movie, price in ₹
        <input className="glass-input mt-1" type="number" min="1" max="100000" step="0.01" required
          value={config.extraMovie} onChange={(event) => setConfig({ ...config, extraMovie: event.target.value })} />
      </label>
    </section>}
    {featured && <section className="admin-card space-y-3 p-5">
      <label className="block text-sm">Homepage card
        <select className="glass-input mt-1" value={config.featureMode}
          onChange={(event) => setConfig({ ...config, featureMode: event.target.value })}>
          <option value="manual">Choose featured movies</option>
          <option value="trending">Show regional trends automatically</option>
          <option value="hidden">Hide featured card</option>
        </select>
      </label>
      <p className="text-sm text-white/65">In automatic mode, the card uses the visitor’s selected city, showtime availability and ratings when provided. The list below is the fallback.</p>
      <p className="text-sm text-white/65">Visible movies rotate in this order. Release times use India Standard Time.</p>
      <div className="max-w-sm">
        <CitySearch source="both" value={city.code} label={city.name} placeholder="Search catalogue city"
          onChange={(code, name) => { if (code) setCity({ code, name }); }} />
      </div>
      {!current && <p role="status" className="text-sm text-white/65">Loading movies for {city.name}…</p>}
      {current && !options.length && <div className="flex flex-wrap items-center gap-3 text-sm text-white/65">
        <p role="status">{current.failed ? 'Could not load movies.' : 'No movies listed for this city.'}</p>
        <button type="button" className="btn-outline px-3 py-1.5" onClick={() => setRetry((value) => value + 1)}>Retry</button>
      </div>}
    </section>}
    {config.entries.map((entry, index) => <section key={entry.id} className="admin-card space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-48 flex-1 items-center gap-3 text-sm">{featured ? 'Movie' : 'Package'}
          {featured ? <select className="glass-input" required disabled={!options.length}
            value={options.some((movie) => movieKey(movie) === movieKey(entry)) ? movieKey(entry) : entry.title ? 'saved' : ''}
            onChange={(event) => selectMovie(entry.id, event.target.value)}>
            <option value="" disabled>Select a movie</option>
            {entry.title && <option value="saved" disabled>{entry.title} (saved)</option>}
            {options.map((movie) => <option key={movieKey(movie)} value={movieKey(movie)}
              disabled={config.entries.some((other) => other.id !== entry.id && movieKey(other) === movieKey(movie))}>
              {movie.title}{movie.language ? ` · ${movie.language}` : ''}
            </option>)}
          </select> : <input className="glass-input" required maxLength={90} value={entry.name}
            onChange={(event) => edit(entry.id, { name: event.target.value })} />}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={entry.active} onChange={(event) => edit(entry.id, { active: event.target.checked })} /> Visible
        </label>
        {featured && index > 0 && <button type="button" className="btn-outline" onClick={() =>
          setConfig({ ...config, entries: [entry, ...config.entries.filter((item) => item.id !== entry.id)] })}>Move first</button>}
        <button type="button" className="btn-outline" aria-label="Remove entry" onClick={() =>
          setConfig({ ...config, entries: config.entries.filter((item) => item.id !== entry.id) })}><Trash2 size={15} /></button>
      </div>
      {featured ? <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-3 text-sm text-white/65">
          {entry.poster_url ? <img key={entry.poster_url} src={entry.poster_url} alt="" className="h-20 w-14 rounded-lg object-contain bg-black/30"
            onError={(event) => { event.currentTarget.hidden = true; }} /> : null}
          <span>{entry.poster_url ? 'Catalogue poster' : 'No poster available'}</span>
        </div>
        <label className="text-sm">Release time (IST)
          <input type="datetime-local" className="glass-input mt-1" value={entry.release_at}
            onChange={(event) => edit(entry.id, { release_at: event.target.value })} />
        </label>
      </div> : <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">Movies
          <input className="glass-input mt-1" type="number" min="1" max="100" required value={entry.movies}
            onChange={(event) => edit(entry.id, { movies: Number(event.target.value) })} />
        </label>
        <label className="text-sm">Price in ₹
          <input className="glass-input mt-1" type="number" min="1" max="100000" step="0.01" required value={entry.price_paise / 100}
            onChange={(event) => edit(entry.id, { price_paise: Math.round(Number(event.target.value) * 100) })} />
        </label>
        <label className="text-sm">Access days
          <input className="glass-input mt-1" type="number" min="1" max="365" required value={entry.days}
            onChange={(event) => edit(entry.id, { days: Number(event.target.value) })} />
        </label>
      </div>}
      {!featured && <label className="block text-sm">Eligible movie titles (optional)
        <textarea className="glass-input mt-1" rows={2} maxLength={1500} value={entry.movie_titles ?? ''}
          onChange={(event) => edit(entry.id, { movie_titles: event.target.value })} />
        <span className="mt-1 block text-xs text-white/55">Enter one exact catalogue title per line. Leave blank to include all eligible movies.</span>
      </label>}
    </section>)}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-outline" onClick={() => setConfig({ ...config, entries: [
        ...config.entries, featured
          ? { id: crypto.randomUUID(), title: '', release_at: '', poster_url: '', active: true }
          : { id: crypto.randomUUID(), name: '', movies: 3, price_paise: 9900, days: 30, active: true },
      ] })}><Plus size={15} /> {featured ? 'Add movie' : 'Add package'}</button>
      <button type="submit" className="btn-primary" disabled={saving}><Save size={15} /> Save changes</button>
    </div>
  </form>;
}
