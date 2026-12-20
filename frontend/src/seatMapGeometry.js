function gapSize(value) {
  return value === true ? 1 : Number.isInteger(value) && value > 0 ? Math.min(value, 12) : 0;
}

export function seatMapRows(source = []) {
  let pendingSpacer = 0;
  let previousRowIndex;
  const rows = [];
  for (const row of source ?? []) {
    if ((row.is_spacer === true || row.label === '-') && !row.seats?.length) {
      pendingSpacer += gapSize(row.gap_before) || 1;
      continue;
    }
    if (!row.seats?.length) continue;
    const rowIndex = Number.isInteger(row.row_index) ? row.row_index : undefined;
    const rowGap = rowIndex !== undefined && previousRowIndex !== undefined
      ? gapSize(rowIndex - previousRowIndex - 1) : 0;
    let addedColumns = 0;
    let previousSeat;
    const seats = [...row.seats].sort((a, b) => a.column - b.column).map((seat) => {
      if (previousSeat) {
        const explicitGap = Math.max(gapSize(seat.aisle_before), gapSize(previousSeat.aisle_after));
        const physicalGap = seat.column - previousSeat.column - 1;
        addedColumns += Math.max(0, explicitGap - physicalGap);
      } else {
        addedColumns = Math.max(0, gapSize(seat.aisle_before) - (seat.column - 1));
      }
      previousSeat = seat;
      return addedColumns ? { ...seat, column: seat.column + addedColumns } : seat;
    });
    rows.push({ ...row, seats, gap_before: Math.max(gapSize(row.gap_before), rowGap, gapSize(pendingSpacer)) });
    pendingSpacer = 0;
    previousRowIndex = rowIndex;
  }
  return rows;
}

export function physicalRowPositions(rows) {
  let position = 0;
  return rows.map((row, index) => {
    if (index > 0) position += 1 + gapSize(row.gap_before);
    return position;
  });
}
export const seatMapScreenSpan = 0.8;

export function seatMapColumnCount(rows) {
  return rows.reduce((max, row) => row.seats.reduce(
    (rowMax, seat) => Math.max(rowMax, seat.column), max,
  ), 0);
}


export function seatRowDepths(rows, screenSide) {
  const positions = physicalRowPositions(rows);
  const depth = positions.at(-1) ?? 0;
  return screenSide === 'bottom' ? positions.map((position) => depth - position) : positions;
}
