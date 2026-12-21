import { createContext } from 'react';

export const TheatreNavigation = createContext(null);

const fields = ['platform', 'city', 'date', 'venueCode', 'eventCode', 'sid', 'slug'];

export function theatrePreviewPath(show, slug) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...show, slug })) {
    if (fields.includes(key) && value != null && value !== '') params.set(key, String(value));
  }
  return '/theatre-preview?' + params;
}

export function theatrePreviewIdentity(search) {
  const params = new URLSearchParams(search);
  const show = Object.fromEntries(fields.map((field) => [field, params.get(field) || '']));
  const eventPattern = { bookmyshow: /^ET\d+$/, district: /^MV\d+$/ }[show.platform];
  const date = new Date(show.date + 'T00:00:00Z');
  const slugPattern = /^[a-z0-9][a-z0-9-]{0,119}$/i;
  if (!eventPattern?.test?.(show.eventCode) || !slugPattern.test(show.city) ||
      (show.slug && !slugPattern.test(show.slug)) || !/^[a-z0-9_-]{1,30}$/i.test(show.venueCode) ||
      !/^\d{1,24}$/.test(show.sid) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== show.date) return null;
  return show;
}
