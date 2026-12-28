import { useState } from 'react';
import { cinemaLogo, venueIcon } from '../cinemaLogos';
import { theatreHue, theatreInitials } from '../showtimeFilters';

/** A cinema's own logo, or its initials when we don't have one. */
export default function CinemaLogo({ name, city, icon, className = 'h-10 w-10' }) {
  const [failed, setFailed] = useState(null);
  const found = cinemaLogo(name, city) ?? venueIcon(icon);
  const logo = found === failed ? null : found;
  if (logo) return <img src={logo} alt="" width="96" height="96" loading="lazy" decoding="async"
    referrerPolicy="no-referrer" onError={() => setFailed(found)} className={'shrink-0 rounded-xl object-contain ' + className} />;
  return <span aria-hidden="true" style={{ backgroundColor: `hsl(${theatreHue(name)} 45% 27%)` }}
    className={'grid shrink-0 place-items-center rounded-xl text-xs font-extrabold tracking-wide text-white ' + className}>
    {theatreInitials(name)}
  </span>;
}
