import { SiteShiftEntity } from '../../database/entities/site-shift.entity';

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

export function formatDateKolkata(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getShiftBoundsUtcMs(
  shift: Pick<SiteShiftEntity, 'startTime' | 'endTime' | 'crossesMidnight' | 'earlyEntryMinutes' | 'lateEntryMinutes' | 'checkoutGraceMinutes'>,
  shiftDate: string,
): {
  startUtcMs: number;
  endUtcMs: number;
  entryStartUtcMs: number;
  entryEndUtcMs: number;
  checkoutEndUtcMs: number;
} {
  const [y, m, d] = shiftDate.split('-').map(Number);
  const [sh, sm] = shift.startTime.split(':').map(Number);
  const [eh, em] = shift.endTime.split(':').map(Number);

  const startUtcMs = Date.UTC(y, m - 1, d, sh, sm, 0, 0) - IST_OFFSET_MS;
  const endDayOffset = shift.crossesMidnight ? 1 : 0;
  const endUtcMs = Date.UTC(y, m - 1, d + endDayOffset, eh, em, 0, 0) - IST_OFFSET_MS;

  const earlyMs = (shift.earlyEntryMinutes ?? 60) * 60_000;
  const lateMs = (shift.lateEntryMinutes ?? 120) * 60_000;
  const graceMs = (shift.checkoutGraceMinutes ?? 360) * 60_000;

  return {
    startUtcMs,
    endUtcMs,
    entryStartUtcMs: startUtcMs - earlyMs,
    entryEndUtcMs: startUtcMs + lateMs,
    checkoutEndUtcMs: endUtcMs + graceMs,
  };
}

export interface MatchedShift {
  shift: SiteShiftEntity;
  shiftDate: string;
  startUtcMs: number;
  endUtcMs: number;
  checkoutEndUtcMs: number;
}

export function isUnboundedShift(
  shift: Pick<SiteShiftEntity, 'name' | 'startTime' | 'endTime'>,
): boolean {
  const normalized = shift.name.trim().toLowerCase();
  return (
    normalized === 'additional' ||
    (shift.startTime === '00:00' && shift.endTime === '23:59')
  );
}

export function resolveShiftBoundsForDate(
  shift: SiteShiftEntity,
  punchTimeUtc: Date,
): MatchedShift {
  const punchMs = punchTimeUtc.getTime();
  const baseDate = formatDateKolkata(punchTimeUtc);

  if (isUnboundedShift(shift)) {
    const [y, m, d] = baseDate.split('-').map(Number);
    const startUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS;
    const endUtcMs = Date.UTC(y, m - 1, d, 23, 59, 0, 0) - IST_OFFSET_MS;
    const graceMs = (shift.checkoutGraceMinutes ?? 360) * 60_000;
    return {
      shift,
      shiftDate: baseDate,
      startUtcMs,
      endUtcMs,
      checkoutEndUtcMs: endUtcMs + graceMs,
    };
  }

  const candidateDates = [
    addDaysYmd(baseDate, -1),
    baseDate,
    addDaysYmd(baseDate, 1),
  ];

  const inActiveSpan: Array<MatchedShift & { distanceFromStart: number }> = [];
  const allCandidates: Array<MatchedShift & { distanceFromStart: number }> = [];

  for (const shiftDate of candidateDates) {
    const bounds = getShiftBoundsUtcMs(shift, shiftDate);
    const entry: MatchedShift & { distanceFromStart: number } = {
      shift,
      shiftDate,
      startUtcMs: bounds.startUtcMs,
      endUtcMs: bounds.endUtcMs,
      checkoutEndUtcMs: bounds.checkoutEndUtcMs,
      distanceFromStart: Math.abs(punchMs - bounds.startUtcMs),
    };
    allCandidates.push(entry);
    if (punchMs >= bounds.entryStartUtcMs && punchMs <= bounds.checkoutEndUtcMs) {
      inActiveSpan.push(entry);
    }
  }

  const pool = inActiveSpan.length > 0 ? inActiveSpan : allCandidates;
  pool.sort((a, b) => a.distanceFromStart - b.distanceFromStart);
  const best = pool[0];
  return {
    shift: best.shift,
    shiftDate: best.shiftDate,
    startUtcMs: best.startUtcMs,
    endUtcMs: best.endUtcMs,
    checkoutEndUtcMs: best.checkoutEndUtcMs,
  };
}

/**
 * Matches a punch-in timestamp against active shifts for a site.
 * Shifts are capacity-only gates: punch-ins are never rejected by time-of-day.
 * - If requestedShiftId is provided, it must be an active shift for the site;
 *   its shiftDate is resolved without time-window rejection.
 * - If requestedShiftId is omitted, prefers a timed shift whose entry window
 *   contains punchTimeUtc, then falls back to an unbounded (Additional) shift
 *   or the closest active shift.
 */
export function matchShiftForPunchIn(
  shifts: SiteShiftEntity[],
  punchTimeUtc: Date,
  requestedShiftId?: number | null,
): MatchedShift | null {
  if (shifts.length === 0) return null;

  if (requestedShiftId != null) {
    const chosen = shifts.find((s) => s.id === requestedShiftId);
    if (!chosen) return null;
    return resolveShiftBoundsForDate(chosen, punchTimeUtc);
  }

  const punchMs = punchTimeUtc.getTime();
  const baseDate = formatDateKolkata(punchTimeUtc);
  const candidateDates = [
    addDaysYmd(baseDate, -1),
    baseDate,
    addDaysYmd(baseDate, 1),
  ];

  const windowMatches: Array<MatchedShift & { distanceFromStart: number }> = [];

  for (const shift of shifts) {
    if (isUnboundedShift(shift)) continue;
    for (const shiftDate of candidateDates) {
      const bounds = getShiftBoundsUtcMs(shift, shiftDate);
      if (punchMs >= bounds.entryStartUtcMs && punchMs <= bounds.entryEndUtcMs) {
        windowMatches.push({
          shift,
          shiftDate,
          startUtcMs: bounds.startUtcMs,
          endUtcMs: bounds.endUtcMs,
          checkoutEndUtcMs: bounds.checkoutEndUtcMs,
          distanceFromStart: Math.abs(punchMs - bounds.startUtcMs),
        });
      }
    }
  }

  if (windowMatches.length > 0) {
    windowMatches.sort(
      (a, b) => a.distanceFromStart - b.distanceFromStart || a.shift.id - b.shift.id,
    );
    const best = windowMatches[0];
    return {
      shift: best.shift,
      shiftDate: best.shiftDate,
      startUtcMs: best.startUtcMs,
      endUtcMs: best.endUtcMs,
      checkoutEndUtcMs: best.checkoutEndUtcMs,
    };
  }

  const unbounded = shifts.find((s) => isUnboundedShift(s));
  if (unbounded) {
    return resolveShiftBoundsForDate(unbounded, punchTimeUtc);
  }

  const fallback = shifts
    .map((s) => ({
      resolved: resolveShiftBoundsForDate(s, punchTimeUtc),
    }))
    .sort(
      (a, b) =>
        Math.abs(punchMs - a.resolved.startUtcMs) -
          Math.abs(punchMs - b.resolved.startUtcMs) ||
        a.resolved.shift.id - b.resolved.shift.id,
    );

  return fallback[0]?.resolved ?? null;
}

/**
 * Calculates overtime minutes for a shift punch pair.
 * OT = punch-out minus max(punch-in, shift start) minus ot_after_minutes, floored at 0.
 * Returns 0 if ot_enabled is false or if punch-out is missing.
 */
export function calculateOtMinutes(
  shift: Pick<SiteShiftEntity, 'startTime' | 'endTime' | 'crossesMidnight' | 'otEnabled' | 'otAfterMinutes' | 'earlyEntryMinutes' | 'lateEntryMinutes' | 'checkoutGraceMinutes'> | null | undefined,
  shiftDate: string,
  inTime: Date | null | undefined,
  outTime: Date | null | undefined,
): number {
  if (!shift || !shift.otEnabled || !inTime || !outTime) {
    return 0;
  }
  const bounds = getShiftBoundsUtcMs(shift, shiftDate);
  const effectiveStartMs = Math.max(inTime.getTime(), bounds.startUtcMs);
  const workedMinutes = Math.floor((outTime.getTime() - effectiveStartMs) / 60_000);
  return Math.max(workedMinutes - (shift.otAfterMinutes ?? 0), 0);
}
