export function aisleSize(value: unknown) {
  return value === true ? 1
    : typeof value === "number" && Number.isInteger(value) && value > 0 ? Math.min(value, 12) : 0;
}

export function physicalSeatColumn(seat: any, columnOffset = 0): number | null {
  const column = Number.isInteger(seat?.column) && seat.column >= 0 ? seat.column + columnOffset : null;
  return [seat?.physical_column, seat?.grid_column, column].find(
    (value) => Number.isInteger(value) && value >= 1 && value <= 200,
  ) ?? null;
}

export function seatAisles(seat: any) {
  return { aisle_before: aisleSize(seat.aisle_before), aisle_after: aisleSize(seat.aisle_after) };
}

export function rowGeometry(row: any, spacerRows = 0) {
  return {
    gap_before: Math.max(aisleSize(row.gap_before), aisleSize(spacerRows)),
    row_index: Number.isInteger(row.row_index) && row.row_index >= 0 && row.row_index <= 300
      ? row.row_index : null,
  };
}
