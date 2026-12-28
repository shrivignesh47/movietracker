function gapSize(value) {
  return value === true ? 1 : Number.isInteger(value) && value > 0 ? Math.min(value, 12) : 0;
}

/** "EXECUTIVE · A" is row A of the EXECUTIVE section. */
export const shortRow = (label) => String(label ?? '').split('·').pop().trim();

/** The name people see on a ticket, such as G13. */
export function seatName(row, label) {
  const letter = shortRow(row);
  return String(label).toUpperCase().startsWith(letter.toUpperCase()) ? String(label) : letter + label;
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

export function hasInterleavedSections(rows) {
  return rows.some(({ seats }) => {
    const runs = [];
    for (const seat of [...seats].sort((a, b) => a.column - b.column)) {
      const section = seat.section?.trim().toLowerCase();
      if (!section || runs.at(-1) === section) continue;
      runs.push(section);
    }
    // Two repeated section runs on one row are ambiguous without distinct
    // physical rows. Ordinary aisles inside a single section remain valid.
    return runs.length === 4 && runs[0] === runs[2] && runs[1] === runs[3];
  });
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

export function seatMapScreenBounds(rows) {
  const occupiedRows = rows.filter(({ seats }) => seats?.length);
  if (!occupiedRows.length) return { first: 1, last: 1 };
  const median = (values) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
  return {
    first: median(occupiedRows.map(({ seats }) => seats.reduce((min, seat) => Math.min(min, seat.column), Infinity))),
    last: median(occupiedRows.map(({ seats }) => seats.reduce((max, seat) => Math.max(max, seat.column), 0))),
  };
}

export function seatRowDepths(rows, screenSide) {
  const positions = physicalRowPositions(rows);
  const depth = positions.at(-1) ?? 0;
  return screenSide === 'bottom' ? positions.map((position) => depth - position) : positions;
}
