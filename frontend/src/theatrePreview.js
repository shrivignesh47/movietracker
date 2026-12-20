import { physicalRowPositions } from './seatMapGeometry.js';

export const THEATRE_SCREEN_Z = -4;

export function theatreWidth(seats) {
  const edge = seats.reduce((width, { x }) => Math.max(width, Math.abs(x)), 3) + 1.15;
  return { edge, screenWidth: Math.max(5, edge * 1.65) };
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
  const positions = physicalRowPositions(rows);
  const depth = positions.at(-1) ?? 0;
  const columns = rows.reduce((max, row) => row.seats.reduce(
    (rowMax, seat) => Math.max(rowMax, seat.column), max,
  ), 0);
  return rows.flatMap((row, rowIndex) => {
    const distance = screenSide === 'bottom' ? depth - positions[rowIndex] : positions[rowIndex];
    return row.seats.map((seat) => ({
      ...seat,
      id: `${rowIndex}:${seat.column}`,
      row: row.label,
      rowIndex,
      x: (seat.column - (columns + 1) / 2) * 0.68,
      y: distance * 0.19,
      z: distance * 1.05,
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
        src: `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&playsinline=1`,
        thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
        externalUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
      };
    }
  }
  return null;
}
