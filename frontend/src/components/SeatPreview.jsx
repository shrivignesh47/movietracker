import { useEffect, useRef } from 'react';
import { physicalRowPositions } from '../seatMapGeometry';

export default function SeatPreview({ rows = [], best, summary, className = 'h-auto w-24 shrink-0 sm:w-28', label, screenSide }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (summary) {
      const columns = Math.max(1, ...summary.preview.map((row) => row.length));
      const step = Math.min(8, 210 / columns, 125 / Math.max(1, summary.preview.length));
      const left = (canvas.width - columns * step) / 2;
      const cells = summary.preview.join('');
      const marked = (cells.match(/2/g) || []).length;
      const ones = (cells.match(/1/g) || []).length;
      const zeros = (cells.match(/0/g) || []).length;
      const free = ones + marked === summary.available ? '1' : zeros + marked === summary.available ? '0' : '';
      summary.preview.forEach((row, y) => [...row].forEach((cell, x) => {
        if (cell === ' ') return;
        ctx.fillStyle = cell === '2' ? '#fb923c' : cell === free ? '#4ade80' : '#555555';
        ctx.fillRect(left + x * step, 4 + y * step, step * 0.72, step * 0.72);
      }));
      return;
    }
    if (!rows.length) return;
    const columns = Math.max(1, ...rows.flatMap((row) => row.seats.map((seat) => seat.column)));
    // Screen line sits at the bottom: leave a strip for it under the rows, and
    // flip the row order when the data puts the screen at the top so the front
    // row stays next to the line.
    const positions = physicalRowPositions(rows);
    const depth = positions.at(-1) ?? 0;
    const step = Math.min(8, 210 / columns, 114 / (depth + 1));
    const left = (canvas.width - columns * step) / 2;
    const flip = screenSide === 'top';
    const screenY = 4 + (depth + 1) * step + 5;
    ctx.fillStyle = '#716e7f';
    ctx.fillRect(56, screenY, 112, 2);
    rows.forEach((row, index) => {
      const y = flip ? depth - positions[index] : positions[index];
      row.seats.forEach((seat) => {
        const selected = index === best?.rowIndex && best.seats.some((item) => item.column === seat.column);
        ctx.fillStyle = selected ? '#fb923c' : seat.status === 'available' ? '#4ade80' : seat.status === 'unavailable' ? '#1f1f1f' : '#555555';
        ctx.fillRect(left + (seat.column - 1) * step, 4 + y * step, step * 0.72, step * 0.72);
      });
    });
  }, [rows, best, summary, screenSide]);
  return <canvas ref={canvasRef} width={224} height={132} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={className} />;
}
