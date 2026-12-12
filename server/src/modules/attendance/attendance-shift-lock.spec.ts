import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { AttendanceDayEntity, AttendanceDayStatus } from '../../database/entities/attendance-day.entity';
import { AttendancePunchEntity, LocationType, PunchType } from '../../database/entities/attendance-punch.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { PunchRejectionEntity } from '../../database/entities/punch-rejection.entity';
import { RolePermissionEntity } from '../../database/entities/role-permission.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SyncBatchEntity } from '../../database/entities/sync-batch.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { UserEntity, UserRole, UserStatus } from '../../database/entities/user.entity';
import { AdminService } from '../admin/admin.service';
import { PermissionsService } from '../permissions/permissions.service';
import { AttendanceService } from './attendance.service';
import { PunchSyncStatus } from './dto/sync-batch-response.dto';
import { formatDateKolkata } from './shift-time.util';

function matchesWhere(row: any, where: any): boolean {
  if (!where) return true;
  if (Array.isArray(where)) {
    return where.some((w) => matchesWhere(row, w));
  }
  return Object.entries(where).every(([key, val]: [string, any]) => {
    if (val && typeof val === 'object' && '_type' in val) {
      if (val._type === 'in') return val._value.includes(row[key]);
      if (val._type === 'lessThanOrEqual') return row[key] <= val._value;
      if (val._type === 'isNull') return row[key] === null || row[key] === undefined;
      if (val._type === 'not') {
        if (val._value && typeof val._value === 'object' && val._value._type === 'isNull') {
          return row[key] !== null && row[key] !== undefined;
        }
        return row[key] !== val._value;
      }
    }
    return row[key] === val;
  });
}

function createMemoryRepo<T extends Record<string, any>>(
  initial: T[] = [],
  autoId = false,
  idKey = 'id',
): Repository<T> {
  const rows: T[] = [...initial];
  let nextId = 1;

  const repo: any = {
    _rows: rows,
    create: (data: any) => (Array.isArray(data) ? data.map((d) => ({ ...d })) : { ...data }),
    save: async (entityOrArray: any) => {
      const list = Array.isArray(entityOrArray) ? entityOrArray : [entityOrArray];
      const saved = list.map((item) => {
        const copy = { ...item };
        if (autoId && !copy[idKey]) copy[idKey] = nextId++;
        const pk = autoId ? idKey : copy.punchUuid ? 'punchUuid' : copy.officeId ? 'officeId' : copy.userId ? 'userId' : null;
        const idx = pk ? rows.findIndex((r) => r[pk] === copy[pk]) : -1;
        if (idx >= 0) rows[idx] = copy;
        else rows.push(copy);
        return copy;
      });
      return Array.isArray(entityOrArray) ? saved : saved[0];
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
      if (opts.take) res = res.slice(0, opts.take);
      return res.map((r) => ({ ...r }));
    },
    findOne: async (opts: any = {}) => {
      const list = await repo.find(opts);
      return list[0] ?? null;
    },
    count: async (opts: any = {}) => rows.filter((r) => matchesWhere(r, opts.where)).length,
    delete: async (where: any) => {
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matchesWhere(rows[i], where)) rows.splice(i, 1);
      }
    },
  };
  return repo as Repository<T>;
}

describe('AttendanceService Phase 2: Shift Lock, Rejections & Soft Delete', () => {
  let attendanceService: AttendanceService;
  let adminService: AdminService;
  let punchRepo: any;
  let dayRepo: any;
  let shiftRepo: any;
  let manpowerRepo: any;
  let rejectionRepo: any;

  const today = formatDateKolkata(new Date());

  beforeEach(async () => {
    const roleRepo = createMemoryRepo<RoleEntity>([], true);
    const rolePermRepo = createMemoryRepo<RolePermissionEntity>([], true);
    const userRepo = createMemoryRepo<UserEntity>([
      { userId: 'EMP1', name: 'Guard 1', role: UserRole.EMPLOYEE, siteCode: 'SITE_1', status: UserStatus.ACTIVE } as UserEntity,
      { userId: 'EMP2', name: 'Guard 2', role: UserRole.EMPLOYEE, siteCode: 'SITE_1', status: UserStatus.ACTIVE } as UserEntity,
      { userId: 'SUP1', name: 'Supervisor 1', role: UserRole.SUPERVISOR, siteCode: 'SITE_1', status: UserStatus.ACTIVE } as UserEntity,
      { userId: 'EMP_LEGACY', name: 'Legacy Guard', role: UserRole.EMPLOYEE, siteCode: 'SITE_NO_SHIFTS', status: UserStatus.ACTIVE } as UserEntity,
    ]);
    const officeRepo = createMemoryRepo<OfficeConfigEntity>([
      {
        officeId: 'SITE_1',
        name: 'Site One',
        latitude: 28.5,
        longitude: 77.1,
        radiusM: 100,
        timezone: 'Asia/Kolkata',
        syncWindows: ['16:00', '00:00'],
        syncJitterMinutes: 30,
        matchThreshold: 0.38,
        isActive: true,
      } as OfficeConfigEntity,
      {
        officeId: 'SITE_NO_SHIFTS',
        name: 'Legacy Site',
        latitude: 28.5,
        longitude: 77.1,
        radiusM: 100,
        timezone: 'Asia/Kolkata',
        syncWindows: ['16:00', '00:00'],
        syncJitterMinutes: 30,
        matchThreshold: 0.38,
        isActive: true,
      } as OfficeConfigEntity,
    ]);

    punchRepo = createMemoryRepo<AttendancePunchEntity>([], false);
    dayRepo = createMemoryRepo<AttendanceDayEntity>([], true);
    shiftRepo = createMemoryRepo<SiteShiftEntity>([], true);
    manpowerRepo = createMemoryRepo<ShiftManpowerEntity>([], true);
    rejectionRepo = createMemoryRepo<PunchRejectionEntity>([], true);

    const syncBatchRepo = createMemoryRepo<SyncBatchEntity>([], false);
    const photoRepo = createMemoryRepo<UserPhotoEntity>([], true);
    (photoRepo as any).createQueryBuilder = () => ({
      where: () => ({ orderBy: () => ({ getOne: async () => null }) }),
    });
    const userSiteRepo = createMemoryRepo<UserSiteEntity>([]);
    const supRepo = createMemoryRepo<SiteSupervisorEntity>([
      { siteCode: 'SITE_1', userId: 'SUP1' } as SiteSupervisorEntity,
    ]);

    const origFindRoles = roleRepo.find.bind(roleRepo);
    (roleRepo as any).find = async (opts: any) => {
      const roles = await origFindRoles(opts);
      const perms = await rolePermRepo.find();
      return roles.map((r) => ({ ...r, permissions: perms.filter((p) => p.roleId === r.id) }));
    };

    const permissionsService = new PermissionsService(roleRepo, rolePermRepo, userRepo);
    await permissionsService.ensureSystemRolesSeeded();

    attendanceService = new AttendanceService(
      punchRepo,
      dayRepo,
      syncBatchRepo,
      photoRepo,
      officeRepo,
      userRepo,
      userSiteRepo,
      undefined,
      permissionsService,
      undefined,
      undefined,
      supRepo,
      shiftRepo,
      manpowerRepo,
      rejectionRepo,
      roleRepo,
    );

    adminService = new AdminService(
      userRepo,
      userSiteRepo,
      officeRepo,
      punchRepo,
      photoRepo,
      permissionsService,
      undefined,
      undefined,
      supRepo,
      dayRepo,
      shiftRepo,
    );
  });

  function makeSyncItem(overrides: Partial<any> = {}) {
    return {
      punch_uuid: overrides.punch_uuid || `uuid-${Math.random().toString(36).slice(2)}`,
      user_id: overrides.user_id || 'EMP1',
      date_local: overrides.date_local || today,
      type: overrides.type || PunchType.IN,
      location_type: overrides.location_type || LocationType.OFFICE,
      punch_time_utc: overrides.punch_time_utc || `${today}T03:30:00.000Z`, // 09:00 IST
      time_source: 'NTP',
      time_unverified: false,
      latitude: 28.5,
      longitude: 77.1,
      distance_m: 10,
      match_score: 0.9,
      ...overrides,
    };
  }

  it('prevents two simultaneous punches from taking the last slot (last-slot race)', async () => {
    const shift = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_1',
        name: 'A',
        startTime: '08:00',
        endTime: '16:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 180,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );

    await manpowerRepo.save(
      manpowerRepo.create({
        shiftId: shift.id,
        effectiveFrom: today,
        approvedCount: 1,
        requiredCount: 1,
        updatedBy: 'SUP1',
      }),
    );

    const [res1, res2] = await Promise.all([
      attendanceService.syncPunches('EMP1', JSON.stringify([makeSyncItem({ user_id: 'EMP1', punch_uuid: 'p1' })])),
      attendanceService.syncPunches('EMP2', JSON.stringify([makeSyncItem({ user_id: 'EMP2', punch_uuid: 'p2' })])),
    ]);

    const statuses = [res1.results[0].status, res2.results[0].status].sort();
    expect(statuses).toEqual([PunchSyncStatus.ACCEPTED, PunchSyncStatus.REJECTED]);

    const rejected = res1.results[0].status === PunchSyncStatus.REJECTED ? res1.results[0] : res2.results[0];
    expect(rejected.code).toBe('SHIFT_FULL');
    expect(rejectionRepo._rows).toHaveLength(1);
    expect(rejectionRepo._rows[0].rejectionCode).toBe('SHIFT_FULL');
  });

  it('handles night shift across midnight with shift_date = start date', async () => {
    const shiftN = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_1',
        name: 'N',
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

    // 22:15 IST on 2026-12-10 = 16:45 UTC on 2026-12-10
    const inRes = await attendanceService.syncPunches(
      'EMP1',
      JSON.stringify([
        makeSyncItem({
          user_id: 'EMP1',
          punch_uuid: 'night-in',
          date_local: '2026-12-10',
          type: PunchType.IN,
          punch_time_utc: '2026-12-10T16:45:00.000Z',
        }),
      ]),
    );
    expect(inRes.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(inRes.results[0].shift_id).toBe(shiftN.id);
    expect(inRes.results[0].shift_date).toBe('2026-12-10');

    // 06:05 IST on 2026-12-11 = 00:35 UTC on 2026-12-11
    const outRes = await attendanceService.syncPunches(
      'EMP1',
      JSON.stringify([
        makeSyncItem({
          user_id: 'EMP1',
          punch_uuid: 'night-out',
          date_local: '2026-12-11',
          type: PunchType.OUT,
          punch_time_utc: '2026-12-11T00:35:00.000Z',
        }),
      ]),
    );
    expect(outRes.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(outRes.results[0].shift_date).toBe('2026-12-10');

    const day = dayRepo._rows.find((d: any) => d.userId === 'EMP1' && d.date === '2026-12-10');
    expect(day).toBeDefined();
    expect(day.status).toBe(AttendanceDayStatus.COMPLETE);
    expect(day.shiftType).toBe('N');
  });

  it('soft-deletes IN+OUT, blocks removed guard rejoin, and frees slot for replacement', async () => {
    const shift = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_1',
        name: 'A',
        startTime: '08:00',
        endTime: '16:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 180,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );

    await manpowerRepo.save(
      manpowerRepo.create({
        shiftId: shift.id,
        effectiveFrom: today,
        approvedCount: 1,
        requiredCount: 1,
      }),
    );

    await attendanceService.syncPunches(
      'EMP1',
      JSON.stringify([
        makeSyncItem({ user_id: 'EMP1', punch_uuid: 'del-in', type: PunchType.IN }),
        makeSyncItem({
          user_id: 'EMP1',
          punch_uuid: 'del-out',
          type: PunchType.OUT,
          punch_time_utc: `${today}T10:30:00.000Z`,
        }),
      ]),
    );

    const supCaller = { userId: 'SUP1', name: 'Supervisor 1', role: 'SUPERVISOR', siteCode: 'SITE_1' };
    const delRes = await adminService.deletePunch('del-in', 'Guard left post', supCaller);
    expect(delRes.deleted_count).toBe(2);

    const dayAfterDel = dayRepo._rows.find((d: any) => d.userId === 'EMP1' && d.date === today);
    expect(dayAfterDel.status).toBe(AttendanceDayStatus.NO_RECORD);
    expect(dayAfterDel.inTime).toBeNull();

    // Removed guard cannot rejoin
    const rejoinRes = await attendanceService.syncPunches(
      'EMP1',
      JSON.stringify([makeSyncItem({ user_id: 'EMP1', punch_uuid: 'rejoin-1' })]),
    );
    expect(rejoinRes.results[0].status).toBe(PunchSyncStatus.REJECTED);
    expect(rejoinRes.results[0].code).toBe('REMOVED_FROM_SHIFT');

    // Replacement guard CAN take the freed slot
    const replaceRes = await attendanceService.syncPunches(
      'EMP2',
      JSON.stringify([makeSyncItem({ user_id: 'EMP2', punch_uuid: 'replace-1' })]),
    );
    expect(replaceRes.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
  });

  it('never blocks roles with counts_towards_manpower=false or NEW_LOCATION punches', async () => {
    const shift = await shiftRepo.save(
      shiftRepo.create({
        siteCode: 'SITE_1',
        name: 'A',
        startTime: '08:00',
        endTime: '16:00',
        crossesMidnight: false,
        dutyMinutes: 480,
        otEnabled: true,
        otAfterMinutes: 480,
        earlyEntryMinutes: 60,
        lateEntryMinutes: 180,
        checkoutGraceMinutes: 360,
        isActive: true,
      }),
    );

    await manpowerRepo.save(
      manpowerRepo.create({
        shiftId: shift.id,
        effectiveFrom: today,
        approvedCount: 0,
        requiredCount: 0,
      }),
    );

    // Employee blocked when requiredCount = 0
    const empRes = await attendanceService.syncPunches(
      'EMP1',
      JSON.stringify([makeSyncItem({ user_id: 'EMP1', punch_uuid: 'emp-0' })]),
    );
    expect(empRes.results[0].code).toBe('SHIFT_FULL');

    // Supervisor (counts_towards_manpower = false) is NOT blocked
    const supRes = await attendanceService.syncPunches(
      'SUP1',
      JSON.stringify([makeSyncItem({ user_id: 'SUP1', punch_uuid: 'sup-0' })]),
    );
    expect(supRes.results[0].status).toBe(PunchSyncStatus.ACCEPTED);

    // Roaming (NEW_LOCATION) is NOT blocked
    const roamRes = await attendanceService.syncPunches(
      'EMP2',
      JSON.stringify([
        makeSyncItem({
          user_id: 'EMP2',
          punch_uuid: 'roam-0',
          location_type: LocationType.NEW_LOCATION,
        }),
      ]),
    );
    expect(roamRes.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
  });

  it('behaves as before when a site has no shifts', async () => {
    const res = await attendanceService.syncPunches(
      'EMP_LEGACY',
      JSON.stringify([makeSyncItem({ user_id: 'EMP_LEGACY', punch_uuid: 'leg-1' })]),
    );
    expect(res.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(res.results[0].shift_id).toBeNull();
  });

  it('rejects delete for past dates or unauthorized sites', async () => {
    await punchRepo.save(
      punchRepo.create({
        punchUuid: 'old-p',
        userId: 'EMP1',
        siteCode: 'SITE_1',
        dateLocal: '2020-01-01',
        shiftDate: '2020-01-01',
        type: PunchType.IN,
        punchTimeUtc: new Date('2020-01-01T03:00:00Z'),
        locationType: LocationType.OFFICE,
        shiftType: 'GENERAL',
        timeSource: 'NTP',
        timeUnverified: false,
        latitude: 28.5,
        longitude: 77.1,
        distanceM: 5,
        matchScore: 0.9,
        deletedAt: null,
      }),
    );

    const supCaller = { userId: 'SUP1', name: 'Supervisor 1', role: 'SUPERVISOR', siteCode: 'SITE_1' };
    await expect(adminService.deletePunch('old-p', 'Too old', supCaller)).rejects.toThrow(
      BadRequestException,
    );

    const otherSup = { userId: 'SUP_OTHER', name: 'Other Sup', role: 'SUPERVISOR', siteCode: 'SITE_OTHER' };
    await expect(adminService.deletePunch('old-p', 'Wrong site', otherSup)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
