function districtPrice(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function districtColumn(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const column = Number(value);
  return Number.isInteger(column) && column >= 1 && column <= 200 ? column : null;
}

export function districtSession(payload: any, sessionId: string) {
  const sessions = payload?.cinemaInfo?.sessions;
  return Array.isArray(sessions)
    ? sessions.find((entry: any) => String(entry?.sid) === sessionId)
    : null;
}

export function districtAvailability(session: any) {
  function counts(available: unknown, total: unknown) {
    if (typeof available !== "number" || typeof total !== "number" ||
        !Number.isSafeInteger(available) || !Number.isSafeInteger(total) ||
        available < 0 || total < available) return null;
    return { available, total };
  }

  const show = counts(session?.avail, session?.total);
  if (!show) return null;
  const sections = Array.isArray(session.areas) ? session.areas.slice(0, 30).flatMap((area: any) => {
    const section = counts(area?.sAvail, area?.sTotal);
    const label = typeof area?.label === "string" ? area.label.trim().slice(0, 40) : "";
    return section && label ? [{ ...section, label, price: districtPrice(area.price) }] : [];
  }) : [];
  return { ...show, sections };
}

export function districtRows(payload: any, session: any) {
  const areas = (payload?.seatLayout ?? payload)?.colAreas?.objArea;
  if (!Array.isArray(areas) || !areas.length || areas.length > 30) return [];
  return areas.flatMap((area: any, section: number) => {
    if (!Array.isArray(area?.objRow)) return [];
    const areaName = String(area.AreaDesc || area.AreaCode || '').trim().slice(0, 40);
    const sessionArea = area.AreaCode != null && Array.isArray(session?.areas)
      ? session.areas.find((entry: any) => String(entry?.code) === String(area.AreaCode))
      : null;
    const areaPrice = districtPrice(sessionArea?.price) ?? districtPrice(area.AreaPrice);
    const sectionSoldOut = sessionArea?.sAvail === 0 && sessionArea?.sTotal > 0;
    let previousGridRow: number | undefined;
    return [...area.objRow].sort((a, b) => Number(a?.GridRowId) - Number(b?.GridRowId)).flatMap((row: any) => {
      if (!row?.PhyRowId || !Array.isArray(row.objSeat) || row.objSeat.length > 150) return [];
      const seen = new Set<number>();
      const seats = row.objSeat.flatMap((seat: any) => {
        const column = districtColumn(seat?.Xpos) ?? districtColumn(seat?.GridSeatNum);
        const label = String(seat?.displaySeatNumber ?? seat?.StrSeatNumber ?? seat?.seatNumber ?? '').trim();
        if (column === null || !label || seen.has(column)) return [];
        seen.add(column);
        // District's SeatStatus: "0" is free, "1" is taken, "1000" to "1002" are seats it
        // does not sell. Checked seat by seat against BookMyShow's maps of the same shows.
        const statusCode = String(seat?.SeatStatus ?? "");
        const status = sectionSoldOut || ["1", "1000", "1001", "1002"].includes(statusCode) ? "unavailable"
          : statusCode === "0" ? "available" : "unknown";
        return [{ label: label.slice(0, 20), column, block: String(section), section: areaName, price: areaPrice,
          status }];
      }).sort((a: { column: number }, b: { column: number }) => a.column - b.column);
      if (!seats.length) return [];
      const gridRow = Number(row.GridRowId);
      const gap_before = previousGridRow !== undefined && gridRow - previousGridRow > 1;
      previousGridRow = Number.isInteger(gridRow) ? gridRow : undefined;
      return [{ label: [areaName.slice(0, 12), String(row.PhyRowId)].filter(Boolean).join(' · ').slice(0, 20), gap_before, seats }];
    });
  });
}
export function districtRequest(context: any, sessionId: string, eventCode: unknown, city: unknown, date: unknown) {
  if (typeof eventCode !== "string" || !/^MV\d+$/i.test(eventCode) ||
      typeof city !== "string" || !/^[a-z0-9-]{1,80}$/.test(city) ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const cinemaId = Number(context?.cinemaId);
  const providerId = Number(context?.providerId);
  if (!Number.isSafeInteger(cinemaId) || cinemaId < 1 || !Number.isSafeInteger(providerId) || providerId < 1) return null;
  const { moviecode, movieFormatCode, screenFormat, freeSeating } = context;
  if (typeof moviecode !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(moviecode) ||
      typeof movieFormatCode !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(movieFormatCode) ||
      typeof screenFormat !== "string" || !screenFormat.trim() || screenFormat.length > 100) return null;
  return {
    cinemaId, sessionId, providerId,
    screenOnTop: true,
    ...(typeof freeSeating === "boolean" ? { freeSeating } : {}),
    screenFormat, moviecode, movieFormatCode,
    config: { socialDistancing: 1 },
    contentId: eventCode.slice(2),
    cityKey: city,
    sessionDate: date,
    fetchSessions: true,
  };
}
