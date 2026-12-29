import { seatMapColumnCount, seatMapScreenBounds, seatRowDepths } from './seatMapGeometry.js';

export const THEATRE_SCREEN_Z = -4;
const COLUMN_PITCH = 0.68;
const ROW_DEPTH = 1.05;
// Usual multiplex stadium seating: each row sits about 30 cm above the one in front.
const ROW_STEP = 0.3;
// The front row normally starts a little under half a screen-width from the screen.
const FRONT_GAP = 0.45;
const SCREEN_RATIO = 402 / 960;
const featuredTrailers = { 'avengers-doomsday': 'iUmHyeNfcXo' };

export function theatreWidth(rows) {
  const { first, last } = seatMapScreenBounds(rows);
  const centre = (first + last) / 2;
  const edge = Math.max(centre - 1, seatMapColumnCount(rows) - centre) * COLUMN_PITCH;
  // The feed contains the physical seat grid, but no measured screen size.
  // Derive a wide auditorium screen from the median seating span so it scales
  // with each theatre layout instead of using one fixed world-space width.
  return { edge: Math.max(3, edge) + 1.15, screenWidth: (last - first + 1) * COLUMN_PITCH * 0.92 };
}

export function theatreSightline(seat, screenWidth) {
  const distance = seat.z - THEATRE_SCREEN_Z;
  const left = Math.atan2(-screenWidth / 2 - seat.x, distance);
  const right = Math.atan2(screenWidth / 2 - seat.x, distance);
  const degrees = (radians) => Math.round(radians * 180 / Math.PI);
  return {
    screenAngle: degrees(right - left),
    offCentre: degrees(Math.atan2(Math.abs(seat.x), distance)),
    distance: Math.round(Math.hypot(distance, seat.x)),
  };
}

export function theatreSeats(rows, screenSide) {
  const depths = seatRowDepths(rows, screenSide);
  const { first, last } = seatMapScreenBounds(rows);
  const centre = (first + last) / 2;
  const { screenWidth } = theatreWidth(rows);
  // Maps are drawn from above. With the screen at the bottom of the map, someone facing
  // it has the map's right-hand seats on their left.
  const facing = screenSide === 'bottom' ? -1 : 1;
  const front = Math.max(0, screenWidth * FRONT_GAP + THEATRE_SCREEN_Z);
  // Very deep halls slope more gently, so the last row never looks down over the screen.
  const step = Math.min(ROW_STEP, Math.max(2, screenWidth * SCREEN_RATIO) / Math.max(1, ...depths));
  return rows.flatMap((row, rowIndex) => {
    const distance = depths[rowIndex];
    return row.seats.map((seat) => ({
      ...seat,
      id: `${rowIndex}:${seat.column}`,
      row: row.label,
      rowIndex,
      x: (seat.column - centre) * COLUMN_PITCH * facing,
      y: distance * step,
      z: front + distance * ROW_DEPTH,
    }));
  });
}

export function theatreTrailer(trailer) {
  const values = typeof trailer === 'string' ? [trailer] : [
    trailer?.url, trailer?.videoUrl, trailer?.video_url, trailer?.link,
    trailer?.youtubeUrl, trailer?.youtubeId, trailer?.embedUrl, trailer?.src,
  ];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const encoded = value.trim();
    let youtubeId = encoded;
    if (!/^[\w-]{11}$/.test(youtubeId)) {
      try {
        const url = new URL(encoded);
        if (url.protocol !== 'https:' || url.username || url.password) continue;
        if (url.hostname === 'youtu.be') youtubeId = url.pathname.split('/')[1];
        else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
          youtubeId = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]+)$/)?.[1];
        } else if (/\.(mp4|webm)$/i.test(url.pathname)) {
          return { type: 'video', src: url.href };
        } else continue;
      } catch {
        continue;
      }
    }
    if (/^[\w-]{11}$/.test(youtubeId || '')) {
      return {
        type: 'youtube',
        src: `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&playsinline=1&controls=0&disablekb=1&fs=0&rel=0`,
        thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
        still: `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`,
        externalUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
      };
    }
  }
  return null;
}

export function movieTheatreTrailer(movie) {
  return theatreTrailer(movie?.trailer) || theatreTrailer(movie?.fallback_trailer)
    || theatreTrailer(featuredTrailers[movie?.slug]);
}
