import { useEffect, useRef } from 'react';

export default function SeatPreview({ rows = [], best, summary, className = 'h-auto w-24 shrink-0 sm:w-28', label }) {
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
        ctx.fillStyle = cell === '2' ? '#fb7185' : cell === free ? '#34d399' : '#555461';
        ctx.fillRect(left + x * step, 4 + y * step, step * 0.72, step * 0.72);
      }));
      return;
    }
    const columns = Math.max(1, ...rows.flatMap((row) => row.seats.map((seat) => seat.column)));
    const step = Math.min(8, 210 / columns, 116 / rows.length);
    const left = (canvas.width - columns * step) / 2;
    ctx.fillStyle = '#716e7f';
    ctx.fillRect(56, 5, 112, 2);
    rows.forEach((row, index) => row.seats.forEach((seat) => {
      const selected = index === best?.rowIndex && best.seats.some((item) => item.column === seat.column);
      ctx.fillStyle = selected ? '#fb7185' : seat.status === 'available' ? '#34d399' : '#555461';
      ctx.fillRect(left + (seat.column - 1) * step, 13 + index * step, step * 0.72, step * 0.72);
    }));
  }, [rows, best, summary]);
  return <canvas ref={canvasRef} width={224} height={132} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={className} />;
}
