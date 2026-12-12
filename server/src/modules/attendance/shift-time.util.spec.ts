import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { isUnboundedShift, matchShiftForPunchIn } from './shift-time.util';

function makeShift(overrides: Partial<SiteShiftEntity>): SiteShiftEntity {
  return {
    id: 1,
    siteCode: 'SITE-1',
    name: 'A',
    startTime: '07:00',
    endTime: '15:00',
    crossesMidnight: false,
    dutyMinutes: 480,
    otEnabled: true,
    otAfterMinutes: 480,
    earlyEntryMinutes: 60,
    lateEntryMinutes: 120,
    checkoutGraceMinutes: 360,
    isActive: true,
    ...overrides,
  } as SiteShiftEntity;
}

describe('shift-time.util (capacity-only shift logic)', () => {
  it('allows punching into a requested shift outside its time window', () => {
    const shiftA = makeShift({ id: 1, name: 'A', startTime: '07:00', endTime: '15:00' });
    // 20:00 IST = 14:30 UTC (well outside A's 07:00-15:00 window)
    const punchTime = new Date('2026-12-10T14:30:00.000Z');
    const matched = matchShiftForPunchIn([shiftA], punchTime, 1);

    expect(matched).not.toBeNull();
    expect(matched!.shift.id).toBe(1);
    expect(matched!.shiftDate).toBe('2026-12-10');
  });

  it('rejects only when requestedShiftId is not active for the site', () => {
    const shiftA = makeShift({ id: 1, name: 'A' });
    const punchTime = new Date('2026-12-10T01:30:00.000Z');
    const matched = matchShiftForPunchIn([shiftA], punchTime, 999);
    expect(matched).toBeNull();
  });

  it('treats Additional shift as unbounded and resolves to today IST', () => {
    const additional = makeShift({
      id: 8,
      name: 'Additional',
      startTime: '00:00',
      endTime: '23:59',
      otEnabled: false,
    });
    expect(isUnboundedShift(additional)).toBe(true);

    // 23:30 IST on 2026-12-10 = 18:00 UTC
    const punchTime = new Date('2026-12-10T18:00:00.000Z');
    const matched = matchShiftForPunchIn([additional], punchTime, 8);
    expect(matched).not.toBeNull();
    expect(matched!.shiftDate).toBe('2026-12-10');
  });

  it('resolves night shift C (22:00-06:00) after midnight to yesterday shiftDate', () => {
    const shiftC = makeShift({
      id: 3,
      name: 'C',
      startTime: '22:00',
      endTime: '06:00',
      crossesMidnight: true,
    });
    // 02:00 IST on 2026-12-11 = 20:30 UTC on 2026-12-10
    const punchTime = new Date('2026-12-10T20:30:00.000Z');
    const matched = matchShiftForPunchIn([shiftC], punchTime, 3);
    expect(matched).not.toBeNull();
    expect(matched!.shiftDate).toBe('2026-12-10');
  });
});
