import { useEffect, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { emailCampaigns, movies } from '../api';
import { accountNoticeTemplates, campaignFields, campaignTemplates, fillCampaignTemplate } from '../campaignTemplates';
import { movieSlug } from '../movieNavigation';
import CitySearch from './CitySearch';
import { getBrowseCity } from './TrackerSection';

const segments = {
  all: 'Registered accounts opted in to offers',
  checkout: 'Started checkout without paying',
  inactive: 'Signed up without setting an alert',
  paid: 'Recent paying customers',
};
const outcomes = ['queued', 'sending', 'accepted', 'failed', 'uncertain', 'skipped'];
const menuLabel = (value) => {
  const text = String(value ?? '');
  return text.length > 44 ? text.slice(0, 41).trimEnd() + '…' : text;
};

export default function AdminCampaigns() {
  const [draft, setDraft] = useState({ segment: 'all', days: 30, subject: '', message: '' });
  const [history, setHistory] = useState(null);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState(null);
  const [counts, setCounts] = useState(null);
  const [ready, setReady] = useState(false);
  const [accountNotices, setAccountNotices] = useState(false);
  const [postersSupported, setPostersSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [details, setDetails] = useState({});
  const [city, setCity] = useState(null);
  const [defaultCity] = useState(getBrowseCity);
  const [catalogue, setCatalogue] = useState(null);
  const [movie, setMovie] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const cityCode = city?.code ?? defaultCity.code;
  const choices = catalogue?.code === cityCode ? catalogue.movies : null;
  const notice = draft.segment === 'account_notice';
  const hasCampaigns = Boolean(history?.length);
  const poster = movie?.poster_url?.startsWith('https://') ? movie.poster_url : null;
  const promotion = campaignTemplates.find(([id]) => id === templateId);
  const template = promotion ?? accountNoticeTemplates.find(([id]) => id === templateId);
  const showMovieFields = notice ? Boolean(promotion) : !template || Boolean(promotion);
  const fields = template ? [...new Set([...template.slice(2).join(' ').matchAll(/\{(\w+)\}/g)]
    .map(([, field]) => field))].filter((field) => field !== 'movie' && field !== 'city') : [];

  useEffect(() => {
    if (!pickerOpen || !showMovieFields) return;
    let active = true;
    movies('both', cityCode).then(({ data }) => {
      if (active) setCatalogue({ code: cityCode, movies: (data?.movies ?? [])
        .filter((item) => item.title && item.source_movie_id).sort((a, b) => a.title.localeCompare(b.title)) });
    }).catch(() => {
      if (active) setCatalogue({ code: cityCode, movies: [] });
    });
    return () => { active = false; };
  }, [pickerOpen, showMovieFields, cityCode]);

  async function request(input) {
    const { data, error } = await emailCampaigns(input);
    if (error) throw new Error(error.error || error.message || 'Campaign request failed.');
    return data;
  }
  async function load() {
    const data = await request({ action: 'history' });
    setHistory(data.campaigns);
    setReady(data.smtp_ready);
    setAccountNotices(data.account_notices === true);
    setPostersSupported(data.campaign_posters === true);
  }
  useEffect(() => { load().catch((error) => setFeedback(error.message)); }, []);

  async function run(action) {
    setBusy(true);
    setFeedback('');
    try {
      if (action === 'preview') setPreview(await request({ action, ...draft }));
      else if (action === 'queue') {
        const { id } = await request({ action, ...draft, poster_url: notice ? null : poster });
        setSelected(id);
        await load();
        setCounts((await request({ action: 'status', id })).counts);
        setFeedback('Campaign queued. Review the audience before sending.');
      } else if (action === 'send') {
        let remaining = counts.queued;
        while (remaining > 0) {
          const { counts: next } = await request({ action, id: selected });
          setCounts(next);
          const queued = next.queued ?? 0;
          if (queued >= remaining) throw new Error('Sending paused. Refresh the campaign before continuing.');
          remaining = queued;
        }
        setFeedback('Queue processed. Review the delivery outcomes above.');
      } else {
        setCounts((await request({ action, id: selected })).counts);
      }
    } catch (error) {
      setFeedback(error.message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (patch) => {
    setPreview(null);
    setDraft((previous) => ({ ...previous, ...patch }));
  };

  function applyTemplate() {
    const { subject, message } = fillCampaignTemplate(template, {
      ...details, movie: movie?.title, city: city?.name, cityCode, slug: movie?.slug || movieSlug(movie?.title),
    });
    if (subject.length > 120 || message.length > 3600) {
      setFeedback('Shorten the template details to fit the subject and message limits.');
      return;
    }
    const switchToOffers = notice && Boolean(promotion);
    edit({ subject, message, ...(switchToOffers ? { segment: 'all' } : {}) });
    setFeedback(switchToOffers
      ? 'Template applied to the opted-in audience. Preview recipients before queueing.'
      : 'Template applied. Review the subject and message before queueing.');
  }
  return <div className={hasCampaigns
    ? 'grid min-w-0 items-start gap-5 grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))]'
    : 'max-w-3xl'}>
    <form className="admin-card min-w-0 space-y-4 p-3 sm:p-5" onSubmit={(event) => { event.preventDefault(); run('queue'); }}>
      <h3 className="flex items-center gap-2 font-bold"><Mail size={18} /> Compose campaign</h3>
      <fieldset className="min-w-0 space-y-3 rounded-xl border border-white/10 p-3" disabled={busy}>
        <label className="block text-sm">Campaign template
          <select className="glass-input mt-1" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            <option value="">Write your own</option>
            <optgroup label="Account notices">
              {accountNoticeTemplates.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </optgroup>
            <optgroup label="Movies and offers">
              {campaignTemplates.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </optgroup>
          </select>
        </label>
        {showMovieFields && <><CitySearch source="both" value={city?.code ?? ''} label={city?.name ?? ''} placeholder="City (optional)"
          onChange={(code, name) => { setCity(code ? { code, name } : null); setPreview(null); }} />
        {pickerOpen ? <label className="block text-sm">Movie (optional)
          <select className="glass-input mt-1 min-w-0 max-w-full truncate" title={movie?.title}
            value={movie?.source_movie_id ?? ''} onChange={(event) => {
            setMovie(choices?.find((item) => item.source_movie_id === event.target.value) ?? null);
            setPreview(null);
          }}>
            <option value="">No movie selected</option>
            {movie && !choices?.some((item) => item.source_movie_id === movie.source_movie_id) &&
              <option value={movie.source_movie_id}>{menuLabel(movie.title)}</option>}
            {choices?.map((item) => <option key={item.source_movie_id} value={item.source_movie_id}>{menuLabel(item.title)}</option>)}
          </select>
          {movie && <span className="mt-1 block break-words text-xs text-white/80">{movie.title}</span>}
          <span className="text-xs text-white/60">{choices
            ? choices.length ? `Catalogue for ${city?.name ?? defaultCity.name}` : 'No movies loaded for this city.'
            : 'Loading movies…'}</span>
        </label> : <button type="button" className="btn-outline" onClick={() => setPickerOpen(true)}>Choose a movie</button>}
        {poster && <div className="flex items-center gap-3 text-sm">
          <img src={poster} alt={`${movie.title} poster`} className="h-20 w-14 rounded object-contain" />
          <span>{postersSupported ? 'Poster included in the email' : 'Poster delivery is unavailable. Clear the movie to queue without it.'}</span>
        </div>}</>}
        {template && <>
          {fields.length > 0 && <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((field) => <label className="text-sm" key={field}>{campaignFields[field][0]}
              <input className="glass-input mt-1" value={details[field] ?? ''} maxLength={['link', 'update'].includes(field) ? 1000 : 100}
                placeholder={campaignFields[field][1]}
                onChange={(event) => setDetails({ ...details, [field]: event.target.value })} />
            </label>)}
          </div>}
          <button type="button" disabled={fields.some((field) => field !== 'link' && !details[field]?.trim())}
            className="btn-outline max-w-full whitespace-normal text-left" onClick={applyTemplate}>
            {notice && promotion ? 'Use template for opted-in customers' : 'Use template'}
          </button>
        </>}
      </fieldset>
      <div className={notice || draft.segment === 'all' ? 'grid gap-3' : 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]'}>
        <label className="text-sm">Audience
          <select className="glass-input mt-1" value={draft.segment} disabled={busy}
            onChange={(event) => {
              const segment = event.target.value;
              const changingPurpose = notice !== (segment === 'account_notice');
              if (changingPurpose) {
                setTemplateId('');
                setFeedback('');
              }
              edit({ segment, days: draft.days || 30, ...(changingPurpose ? { subject: '', message: '' } : {}) });
            }}>
            {Object.entries(segments).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            {accountNotices && <option value="account_notice">All verified signups · account notices</option>}
          </select>
        </label>
        {!notice && draft.segment !== 'all' && <label className="text-sm">Lookback days
          <input type="number" className="glass-input mt-1" min="1" max="90" required disabled={busy} value={draft.days}
            onChange={(event) => edit({ days: Number(event.target.value) })} />
        </label>}
      </div>
      <p className="text-xs text-white/60">{notice
        ? 'Use for account or service notices. This audience includes verified users who opted out of offers.'
        : 'Recipients are drawn from verified account emails that opted in. Preview shows the eligible count.'}</p>
      <label className="block text-sm">Subject
        <input className="glass-input mt-1" required maxLength={120} disabled={busy} value={draft.subject} onChange={(event) => edit({ subject: event.target.value })} />
      </label>
      <label className="block text-sm">Message
        <textarea rows={6} className="glass-input mt-1" required maxLength={3600} disabled={busy} value={draft.message} onChange={(event) => edit({ message: event.target.value })} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !draft.days} className="btn-outline" onClick={() => run('preview')}>Preview audience</button>
        <button type="submit" disabled={busy || !preview?.count || (!notice && poster && !postersSupported)} className="btn-primary">Queue campaign</button>
        {preview && <p className="text-sm text-white/70">{preview.count} recipients</p>}
      </div>
      {!hasCampaigns && <p role="status" className="text-sm text-white/70 empty:hidden">{feedback}</p>}
    </form>
    {hasCampaigns && <section className="admin-card min-w-0 space-y-4 p-3 sm:p-5">
      <h3 className="font-bold">Campaign activity</h3>
      {!ready && <p className="text-sm text-amber-300">Email relay is unavailable.</p>}
      <label className="block text-sm">Campaign
        <select className="glass-input mt-1 min-w-0 max-w-full truncate" value={selected} disabled={busy} onChange={(event) => {
          setSelected(event.target.value);
          setCounts(null);
        }}>
          <option value="">Select a campaign</option>
          {history.map((campaign) => <option key={campaign.id} value={campaign.id}>{menuLabel(campaign.subject)} · {campaign.audience_size}</option>)}
        </select>
      </label>
      {selected && <p className="break-words text-sm text-white/80">{history.find((item) => item.id === selected)?.subject}</p>}
      {counts && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {outcomes.map((outcome) => <div key={outcome} className="rounded-lg border border-white/10 bg-white/5 p-2">
          <dt className="text-xs capitalize text-white/60">{outcome}</dt><dd className="font-bold">{counts[outcome] ?? 0}</dd>
        </div>)}
      </dl>}
      {selected && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="btn-outline" onClick={() => run('status')}>Refresh status</button>
        <button type="button" disabled={busy || !ready || !counts?.queued} className="btn-primary" onClick={() => {
          const audience = history?.find((item) => item.id === selected)?.segment === 'account_notice'
            ? 'verified account holders' : 'opted-in recipients';
          if (window.confirm(`Send this campaign to up to ${counts.queued} ${audience}?`)) run('send');
        }}><Send size={15} /> {busy ? 'Processing…' : 'Send campaign'}</button>
      </div>}
      <p role="status" className="text-sm text-white/70">{feedback}</p>
    </section>}
  </div>;
}
