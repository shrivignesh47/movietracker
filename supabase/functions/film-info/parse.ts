// Reads critics' ratings, review openings and the trailer from a District film page.
const text = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The first few words of a review. The full text stays with its publisher. */
export function opening(review: unknown): string {
  const lines = String(review ?? "").split(/\n+/).map((line) => line.trim())
    .filter((line) => line && !/:$/.test(line) && (line.length > 40 || /[.!?]$/.test(line)));
  const words = (lines[0] ?? "").replace(/\s+/g, " ").split(" ");
  let out = "";
  for (const word of words) {
    if ((out + " " + word).length > 90) return out.replace(/[\s,;:–-]+$/, "") + "…";
    out = (out + " " + word).trim();
    if (out.length > 35 && /[.!?]$/.test(word)) break;
  }
  return out;
}

export function filmInfo(html: string, id: string) {
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!json) return null;
  let movie: any;
  try { movie = JSON.parse(json)?.props?.pageProps?.data?.movieData?.meta?.movie; } catch { return null; }
  if (!movie || "MV" + movie.content_id !== id) return null;

  const scores = new Map<string, number>();
  for (const entry of Array.isArray(movie.ratings) ? movie.ratings : []) {
    const score = Number(entry?.value) / Number(entry?.dwh_source?.rating_base || 5) * 10;
    const name = text(entry?.dwh_source?.name, 60);
    if (name && score > 0 && score <= 10) scores.set(name, Math.round(score * 10) / 10);
  }
  const reviews = (Array.isArray(movie.reviews) ? movie.reviews : []).slice(0, 6).map((review: any) => {
    const publication = text(review?.dwh_source?.name, 60);
    return { publication, critic: text(review?.reviewer, 60), quote: opening(review?.text), score: scores.get(publication) ?? null };
  }).filter((review: any) => review.publication && review.quote);
  const values = [...scores.values()];
  const trailer = String(movie.heroTrailer || movie.trailer || "");
  return {
    rating: values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10 : null,
    critics: values.length,
    reviews,
    trailer: /^https:\/\/(?:youtu\.be|(?:www\.)?youtube\.com)\//.test(trailer) ? trailer.slice(0, 120) : null,
  };
}
