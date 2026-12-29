import { Star } from 'lucide-react';

export function FilmRating({ info, className = '' }) {
  if (!info?.rating) return null;
  return <span className={'inline-flex items-center gap-1 text-xs font-bold tabular-nums text-white ' + className}
    title={`Average of ${info.critics} ${info.critics === 1 ? 'critic' : 'critics'}`}>
    <Star size={12} fill="currentColor" className="text-accent-400" aria-hidden="true" />
    <span className="sr-only">Critics’ rating </span>{info.rating}<span className="font-medium text-white/60">/10</span>
  </span>;
}

/** What named critics said, in their opening words, with a link to the rest. */
export default function FilmReviews({ info, film }) {
  if (!info?.reviews?.length) return null;
  return <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-24 pt-4">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id="reviews-title" className="text-xl font-extrabold tracking-tight">What critics say</h2>
      <a href={`https://www.district.in/movies/${film.slug}-movie-tickets-${film.id}`} target="_blank" rel="noopener noreferrer"
        className="text-sm text-white/65 underline underline-offset-4 hover:text-white">Read full reviews on District</a>
    </div>
    <ul className="no-scrollbar -mx-4 mt-3 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4">
      {info.reviews.map((review) => <li key={review.publication + review.critic}
        className="flex w-[17rem] shrink-0 snap-start flex-col rounded-2xl border border-white/10 bg-[#121317] p-4">
        <div className="flex items-center justify-between gap-3">
          <b className="truncate text-sm">{review.publication}</b>
          {review.score && <span className="shrink-0 text-sm font-bold tabular-nums">{review.score}<span className="font-medium text-white/60">/10</span></span>}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-white/80">“{review.quote}”</p>
        {review.critic && !review.critic.startsWith(review.publication) && <p className="mt-auto pt-3 text-xs text-white/55">{review.critic}</p>}
      </li>)}
    </ul>
  </section>;
}
