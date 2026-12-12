import { DataSource, Repository } from 'typeorm';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { AttendancePunchEntity, LocationType, PunchMethod, PunchType } from '../../database/entities/attendance-punch.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { PunchRejectionEntity } from '../../database/entities/punch-rejection.entity';
import { RolePermissionEntity } from '../../database/entities/role-permission.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { UserEntity, UserRole, UserStatus } from '../../database/entities/user.entity';
import { SiteSnapshotService } from '../attendance/site-snapshot.service';
import { calculateOtMinutes, formatDateKolkata } from '../attendance/shift-time.util';
import { PermissionsService } from '../permissions/permissions.service';
import { ReportsService } from './reports.service';

function matchesWhere(row: any, where: any): boolean {
  if (!where) return true;
  if (Array.isArray(where)) return where.some((w) => matchesWhere(row, w));
  return Object.entries(where).every(([key, val]: [string, any]) => {
    if (val && typeof val === 'object' && '_type' in val) {
      if (val._type === 'in') return val._value.includes(row[key]);
      if (val._type === 'lessThanOrEqual') return row[key] <= val._value;
      if (val._type === 'isNull') return row[key] === null || row[key] === undefined;
    }
    return row[key] === val;
  });
}

function createMemoryRepo<T extends Record<string, any>>(initial: T[] = [], autoId = false): Repository<T> {
  const rows: T[] = [...initial];
  let nextId = 1;
  const repo: any = {
    _rows: rows,
    create: (data: any) => (Array.isArray(data) ? data.map((d) => ({ ...d })) : { ...data }),
    save: async (e: any) => {
      const list = Array.isArray(e) ? e : [e];
      const saved = list.map((item) => {
        const copy = { ...item };
        if (autoId && !copy.id) copy.id = nextId++;
        rows.push(copy);
        return copy;
      });
      return Array.isArray(e) ? saved : saved[0];
    },
    find: async (opts: any = {}) => {
      let res = rows.filter((r) => matchesWhere(r, opts.where));
      if (opts.order) {
        const entries = Object.entries(opts.order);
        res = [...res].sort((a, b) => {
          for (const [k, dir] of entries) {
            if (a[k] === b[k]) continue;
            const cmp = a[k] < b[k] ? -1 : 1;
            return dir === 'DESC' ? -cmp : cmp;
          }
          return 0;
        });
      }
      return res.map((r) => ({ ...r }));
    },
    findOne: async (opts: any = {}) => (await repo.find(opts))[0] ?? null,
    count: async (opts: any = {}) => rows.filter((r) => matchesWhere(r, opts.where)).length,
  };
  return repo as Repository<T>;
}

describe('ReportsService Phase 3: Shortage Flags, OT, and Today-by-Shift', () => {
  let reportsService: ReportsService;
  let shiftRepo: any;
  let manpowerRepo: any;
  let punchRepo: any;
  let userRepo: any;
  let rejectionRepo: any;

  const supCaller = { userId: 'SUP_1', name: 'Sup 1', role: 'SUPERVISOR', siteCode: 'SITE_A' };

  beforeEach(async () => {
    const roleRepo = createMemoryRepo<RoleEntity>([], true);
    const rolePermRepo = createMemoryRepo<RolePermissionEntity>([], true);
    userRepo = createMemoryRepo<UserEntity>([
      { userId: 'SUP_1', name: 'Sup 1', role: UserRole.SUPERVISOR, siteCode: 'SITE_A', status: UserStatus.ACTIVE } as UserEntity,
    ]);
    const origFindRoles = roleRepo.find.bind(roleRepo);
    (roleRepo as any).find = async (opts: any) => {
      const roles = await origFindRoles(opts);
      const perms = await rolePermRepo.find();
      return roles.map((r) => ({ ...r, permissions: perms.filter((p) => p.roleId === r.id) }));
    };
    const permissionsService = new PermissionsService(roleRepo, rolePermRepo, userRepo);
    await permissionsService.ensureSystemRolesSeeded();

    const officeRepo = createMemoryRepo<OfficeConfigEntity>([
      { officeId: 'SITE_A', name: 'Site Alpha', isActive: true } as OfficeConfigEntity,
      { officeId: 'SITE_B', name: 'Site Beta', isActive: true } as OfficeConfigEntity,
    ]);
    const userSiteRepo = createMemoryRepo<UserSiteEntity>([]);
    const supRepo = createMemoryRepo<SiteSupervisorEntity>([
      { siteCode: 'SITE_A', userId: 'SUP_1' } as SiteSupervisorEntity,
    ]);
    const dayRepo = createMemoryRepo<AttendanceDayEntity>([], true);
    punchRepo = createMemoryRepo<AttendancePunchEntity>([], false);
    const snapshotRepo = createMemoryRepo<SiteDailySnapshotEntity>([], true);
    shiftRepo = createMemoryRepo<SiteShiftEntity>([], true);
    manpowerRepo = createMemoryRepo<ShiftManpowerEntity>([], true);
    rejectionRepo = createMemoryRepo<PunchRejectionEntity>([], true);

    reportsService = new ReportsService(
      dayRepo,
      punchRepo,
      officeRepo,
      snapshotRepo,
      userRepo,
      userSiteRepo,
      permissionsService,
      {} as SiteSnapshotService,
      { options: { type: 'sqlite' } } as DataSource,
      supRepo,
      shiftRepo,
      manpowerRepo,
      rejectionRepo,
      roleRepo,
    );
  });

  it('computes OT accurately and returns 0 for G shift (ot_enabled=false) and missed punch-out', () => {
    const shiftA = {
      startTime: '06:00',
      endTime: '14:00',
      crossesMidnight: false,
      otEnabled: true,
      otAfterMinutes: 480,
      earlyEntryMinutes: 60,
      lateEntryMinutes: 120,
      checkoutGraceMinutes: 360,
    };

    // Early punch-in at 05:30 IST (00:00Z), punch-out at 15:30 IST (10:00Z)
    // Later of (punch-in 05:30, shift start 06:00) is 06:00 -> worked = 570 min -> OT = 570 - 480 = 90 min
    const ot = calculateOtMinutes(
      shiftA,
      '2026-12-10',
      new Date('2026-12-10T00:00:00.000Z'),
      new Date('2026-12-10T10:00:00.000Z'),
    );
    expect(ot).toBe(90);

    // Missed punch-out -> 0 OT
    expect(calculateOtMinutes(shiftA, '2026-12-10', new Date('2026-12-10T00:00:00.000Z'), null)).toBe(0);

    // G shift (9h, ot_enabled = false) -> 0 OT even after 12 hours
    const shiftG = { ...shiftA, startTime: '09:00', endTime: '18:00', otEnabled: false, otAfterMinutes: 540 };
    expect(
      calculateOtMinutes(
        shiftG,
        '2026-12-10',
        new Date('2026-12-10T03:30:00.000Z'),
        new Date('2026-12-10T15:30:00.000Z'),
      ),
    ).toBe(0);
  });

  it('computes shortage flags with exact 5% boundary (GREEN, YELLOW, RED, UPCOMING) and CSV', async () => {
    const pastDate = '2026-01-10';
    const futureDate = '2099-01-10';

    const sGreen = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_A',
        name: 'A',
        startTime: '06:00',
        endTime: '14:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 120,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );
    const sYellow = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_A',
        name: 'B',
        startTime: '14:00',
        endTime: '22:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 120,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );
    const sRed = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_A',
        name: 'C',
        startTime: '22:00',
        endTime: '06:00',
        crossesMidnight: true,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 120,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );

    // Also create a shift on SITE_B which SUP_1 must NOT see
    await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_B',
        name: 'X',
        startTime: '06:00',
        endTime: '14:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 120,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );

    // Green: req 2, marked 2 -> shortage 0
    await manpowerRepo.save(manpowerRepo.create({ shiftId: sGreen.id, effectiveFrom: pastDate, approvedCount: 2, requiredCount: 2 }));
    // Yellow: req 100, marked 95 -> shortage 5 (exactly 5.0% -> YELLOW)
    await manpowerRepo.save(manpowerRepo.create({ shiftId: sYellow.id, effectiveFrom: pastDate, approvedCount: 100, requiredCount: 100 }));
    // Red: req 100, marked 94 -> shortage 6 (> 5% -> RED)
    await manpowerRepo.save(manpowerRepo.create({ shiftId: sRed.id, effectiveFrom: pastDate, approvedCount: 100, requiredCount: 100 }));

    for (let i = 1; i <= 95; i++) {
      const uid = `U_${i}`;
      await userRepo.save(userRepo.create({ userId: uid, name: uid, role: UserRole.EMPLOYEE, siteCode: 'SITE_A', status: UserStatus.ACTIVE }));
      if (i <= 2) {
        await punchRepo.save(punchRepo.create({ punchUuid: `g-${i}`, userId: uid, siteCode: 'SITE_A', shiftId: sGreen.id, shiftDate: pastDate, dateLocal: pastDate, type: PunchType.IN, locationType: LocationType.OFFICE, deletedAt: null }));
      }
      await punchRepo.save(punchRepo.create({ punchUuid: `y-${i}`, userId: uid, siteCode: 'SITE_A', shiftId: sYellow.id, shiftDate: pastDate, dateLocal: pastDate, type: PunchType.IN, locationType: LocationType.OFFICE, deletedAt: null }));
      if (i <= 94) {
        await punchRepo.save(punchRepo.create({ punchUuid: `r-${i}`, userId: uid, siteCode: 'SITE_A', shiftId: sRed.id, shiftDate: pastDate, dateLocal: pastDate, type: PunchType.IN, locationType: LocationType.OFFICE, deletedAt: null }));
      }
    }

    const report = await reportsService.getShortageReport(supCaller, pastDate);
    expect(report.rows.every((r) => r.site_code === 'SITE_A')).toBe(true);

    const byName = new Map(report.rows.map((r) => [r.shift_name, r]));
    expect(byName.get('A')?.shortage).toBe(0);
    expect(byName.get('A')?.flag).toBe('GREEN');
    expect(byName.get('B')?.shortage).toBe(5);
    expect(byName.get('B')?.flag).toBe('YELLOW');
    expect(byName.get('C')?.shortage).toBe(6);
    expect(byName.get('C')?.flag).toBe('RED');

    const csv = reportsService.shortageReportToCsv(report);
    expect(csv).toContain('Site Name,Site Code,Shift,Required,Marked,Shortage,Flag');
    expect(csv).toContain('SITE_A,B,100,95,5,YELLOW');

    // Future date -> Upcoming, not red!
    const upcoming = await reportsService.getShortageReport(supCaller, futureDate);
    expect(upcoming.rows.every((r) => r.flag === 'UPCOMING')).toBe(true);
  });

  it('returns today-by-shift grouped attendance including rejected punches', async () => {
    const today = formatDateKolkata(new Date());
    const sA = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_A',
        name: 'A',
        startTime: '06:00',
        endTime: '14:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 120,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );

    await userRepo.save(userRepo.create({ userId: 'E1', name: 'Guard One', role: UserRole.EMPLOYEE, siteCode: 'SITE_A', status: UserStatus.ACTIVE }));
    await punchRepo.save(
      punchRepo.create({
        punchUuid: 'p-in',
        userId: 'E1',
        siteCode: 'SITE_A',
        shiftId: sA.id,
        shiftName: 'A',
        shiftDate: today,
        dateLocal: today,
        type: PunchType.IN,
        locationType: LocationType.OFFICE,
        method: PunchMethod.SELF,
        punchTimeUtc: new Date(`${today}T00:30:00.000Z`),
        deletedAt: null,
      }),
    );
    await rejectionRepo.save(
      rejectionRepo.create({
        punchUuid: 'p-rej',
        userId: 'E1',
        siteCode: 'SITE_A',
        shiftId: sA.id,
        shiftName: 'A',
        shiftDate: today,
        type: 'IN',
        method: 'SELF',
        rejectionCode: 'SHIFT_FULL',
        rejectionReason: 'Shift A is full (1/1).',
        punchTimeUtc: new Date(),
      }),
    );

    const res = await reportsService.getTodayByShift(supCaller, today);
    expect(res.sites).toHaveLength(1);
    expect(res.sites[0].site_code).toBe('SITE_A');
    expect(res.sites[0].shifts[0].records).toHaveLength(1);
    expect(res.sites[0].rejected_punches).toHaveLength(1);
    expect(res.sites[0].rejected_punches[0].rejection_code).toBe('SHIFT_FULL');
  });
});
