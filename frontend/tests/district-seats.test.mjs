import assert from 'node:assert/strict';
import test from 'node:test';
import { districtRows } from '../../supabase/functions/seat-layout/district.ts';

const layout = (statuses) => ({ colAreas: { objArea: [{ AreaCode: 'EX', AreaDesc: 'EXECUTIVE', objRow: [{
  PhyRowId: 'A', GridRowId: 1,
  objSeat: statuses.map((SeatStatus, index) => ({ GridSeatNum: index + 1, displaySeatNumber: String(index + 1), SeatStatus })),
}] }] } });
const statuses = (payload, session) => districtRows(payload, session)[0].seats.map(({ status }) => status);

test('District seats: 0 is free, 1 is taken, special seats are never offered', () => {
  assert.deepEqual(statuses(layout(['0', '1', 0, 1, '1000', '1001', '1002', '7', undefined])),
    ['available', 'unavailable', 'available', 'unavailable', 'unavailable', 'unavailable', 'unavailable', 'unknown', 'unknown']);
});

test('a section District counts as sold out has no free seats', () => {
  assert.deepEqual(statuses(layout(['0', '1']), { areas: [{ code: 'EX', sAvail: 0, sTotal: 2 }] }), ['unavailable', 'unavailable']);
});
