export function districtRows(payload: any, availableStatus: string) {
  const areas = (payload?.seatLayout ?? payload)?.colAreas?.objArea;
  if (!Array.isArray(areas) || !areas.length || areas.length > 30 || !availableStatus) return [];
  return areas.flatMap((area: any, section: number) => {
    if (!Array.isArray(area?.objRow)) return [];
    const areaName = String(area.AreaDesc || area.AreaCode || '').trim().slice(0, 40);
    const areaPrice = area.AreaPrice == null || area.AreaPrice === '' ? null : Number(area.AreaPrice);
    return area.objRow.flatMap((row: any) => {
      if (!row?.PhyRowId || !Array.isArray(row.objSeat) || row.objSeat.length > 150) return [];
      const seen = new Set<number>();
      const seats = [...row.objSeat].sort((a, b) => Number(a?.GridSeatNum) - Number(b?.GridSeatNum)).flatMap((seat: any) => {
        const column = Number(seat?.GridSeatNum);
        const label = String(seat?.displaySeatNumber ?? seat?.seatNumber ?? '').trim();
        if (!Number.isInteger(column) || column < 1 || column > 200 || !label || seat?.SeatStatus == null || seen.has(column)) return [];
        seen.add(column);
        return [{ label: label.slice(0, 20), column, block: String(section), section: areaName, price: areaPrice,
          status: String(seat.SeatStatus) === availableStatus ? 'available' : 'unavailable' }];
      });
      return seats.length ? [{ label: [areaName.slice(0, 12), String(row.PhyRowId)].filter(Boolean).join(' · ').slice(0, 20), seats }] : [];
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
