import { useState } from 'react';
import { ArrowUpRight, Megaphone, Pause, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import useSitePromotions from './useSitePromotions';
import { promotionUrl } from '../promotionUrl';
import './site-promotions.css';

function PromotionLink({ promotion, compact = false }) {
  const url = promotionUrl(promotion.button_url);
  if (!url || !promotion.button_label) return null;
  const className = compact
    ? 'shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-accent-200 hover:text-white'
    : 'btn-outline mt-4';
  const text = <>{promotion.button_label} <ArrowUpRight size={14} aria-hidden="true" /></>;
  return url.startsWith('/') ? <Link to={url} className={className}>{text}</Link>
    : <a href={url} className={className} target="_blank" rel="noopener noreferrer">{text}</a>;
}

export function AnnouncementBar() {
  const [paused, setPaused] = useState(false);
  const [announcement] = useSitePromotions('ticker');
  if (!announcement) return null;
  return (
    <aside aria-label="Announcement" className="site-announcement" data-paused={paused}>
      <Megaphone size={15} className="shrink-0 text-accent-300" aria-hidden="true" />
      <div className="site-announcement-window" tabIndex={0}>
        <div className="site-announcement-motion">
          <span>{announcement.message}</span>
          <span aria-hidden="true">{announcement.message}</span>
        </div>
      </div>
      <PromotionLink promotion={announcement} compact />
      <button type="button" aria-label={paused ? 'Play announcement' : 'Pause announcement'}
        className="site-announcement-toggle rounded p-1 text-white/70 hover:text-white" onClick={() => setPaused(!paused)}>
        {paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
    </aside>
  );
}

export function PromotionCards() {
  const cards = useSitePromotions('card');
  if (!cards.length) return null;
  return (
    <section aria-label="MovieTracker announcements" className="mx-auto max-w-7xl px-4 py-5">
      <div className="grid gap-4 md:grid-cols-2">
        {cards.map((card) => <article key={card.id} className="glass-panel border-accent-500/25 px-5 py-5">
          <Megaphone size={18} className="mb-2 text-accent-300" aria-hidden="true" />
          {card.title && <h2 className="text-lg font-bold">{card.title}</h2>}
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-white/70">{card.message}</p>
          <PromotionLink promotion={card} />
        </article>)}
      </div>
    </section>
  );
}
