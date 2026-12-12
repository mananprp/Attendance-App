import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { RolePermissionEntity } from '../../database/entities/role-permission.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { UserEntity, UserRole, UserStatus } from '../../database/entities/user.entity';
import { PermissionsService } from '../permissions/permissions.service';
import { ShiftsService, getTodayKolkata } from './shifts.service';

function matchesWhere(row: any, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, val]: [string, any]) => {
    if (val && typeof val === 'object' && '_type' in val) {
      if (val._type === 'in') return val._value.includes(row[key]);
      if (val._type === 'lessThanOrEqual') return row[key] <= val._value;
    }
    return row[key] === val;
  });
}

function createMemoryRepo<T extends Record<string, any>>(
  initial: T[] = [],
  autoId = false,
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
        if (autoId && !copy.id) copy.id = nextId++;
        if (!copy.createdAt) copy.createdAt = new Date();
        if (!copy.updatedAt) copy.updatedAt = new Date();
        const idx = autoId
          ? rows.findIndex((r) => r.id === copy.id)
          : -1;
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

describe('ShiftsService (Phase 1)', () => {
  let permissionsService: PermissionsService;
  let shiftsService: ShiftsService;

  const superAdminCaller = {
    userId: 'SA_1',
    name: 'Super Admin',
    role: 'SUPER_ADMIN',
    siteCode: 'SITE_A',
  };

  const supervisorCaller = {
    userId: 'SUP_1',
    name: 'Supervisor One',
    role: 'SUPERVISOR',
    siteCode: 'SITE_A',
  };

  beforeEach(async () => {
    const roleRepo = createMemoryRepo<RoleEntity>([], true);
    const rolePermRepo = createMemoryRepo<RolePermissionEntity>([], true);
    const userRepo = createMemoryRepo<UserEntity>([
      {
        userId: 'SA_1',
        name: 'Super Admin',
        passwordHash: 'x',
        role: UserRole.SUPER_ADMIN,
        siteCode: 'SITE_A',
        status: UserStatus.ACTIVE,
      } as UserEntity,
      {
        userId: 'SUP_1',
        name: 'Supervisor One',
        passwordHash: 'x',
        role: UserRole.SUPERVISOR,
        siteCode: 'SITE_A',
        status: UserStatus.ACTIVE,
      } as UserEntity,
    ]);
    const officeRepo = createMemoryRepo<OfficeConfigEntity>([
      {
        officeId: 'SITE_A',
        name: 'Site Alpha',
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
        officeId: 'SITE_B',
        name: 'Site Beta',
        latitude: 28.6,
        longitude: 77.2,
        radiusM: 100,
        timezone: 'Asia/Kolkata',
        syncWindows: ['16:00', '00:00'],
        syncJitterMinutes: 30,
        matchThreshold: 0.38,
        isActive: true,
      } as OfficeConfigEntity,
    ]);
    const userSiteRepo = createMemoryRepo<UserSiteEntity>([]);
    const supRepo = createMemoryRepo<SiteSupervisorEntity>([
      { siteCode: 'SITE_A', userId: 'SUP_1', assignedBy: 'SA_1' } as SiteSupervisorEntity,
    ]);
    const shiftRepo = createMemoryRepo<SiteShiftEntity>([], true);
    const manpowerRepo = createMemoryRepo<ShiftManpowerEntity>([], true);

    // Link role permissions for PermissionsService.listRoles
    const origFindRoles = roleRepo.find.bind(roleRepo);
    (roleRepo as any).find = async (opts: any) => {
      const roles = await origFindRoles(opts);
      const perms = await rolePermRepo.find();
      return roles.map((r) => ({
        ...r,
        permissions: perms.filter((p) => p.roleId === r.id),
      }));
    };

    permissionsService = new PermissionsService(roleRepo, rolePermRepo, userRepo);
    await permissionsService.ensureSystemRolesSeeded();

    shiftsService = new ShiftsService(
      shiftRepo,
      manpowerRepo,
      officeRepo,
      userSiteRepo,
      supRepo,
      userRepo,
      permissionsService,
    );
  });

  it('seeds counts_towards_manpower and Phase 1 permissions accurately', async () => {
    const roles = await permissionsService.listRoles();
    const byName = new Map(roles.map((r) => [r.name, r]));

    expect(byName.get('EMPLOYEE')?.counts_towards_manpower).toBe(true);
    expect(byName.get('SUPERVISOR')?.counts_towards_manpower).toBe(false);
    expect(byName.get('ADMIN')?.counts_towards_manpower).toBe(false);
    expect(byName.get('SUPER_ADMIN')?.counts_towards_manpower).toBe(false);

    expect(byName.get('SUPERVISOR')?.permissions).toContain('manpower.manage');
    expect(byName.get('SUPERVISOR')?.permissions).not.toContain('shifts.manage');
    expect(byName.get('SUPER_ADMIN')?.permissions).toContain('shifts.manage');
    expect(byName.get('SUPER_ADMIN')?.permissions).toContain('manpower.manage');
  });

  it('creates, edits, deactivates and prevents duplicate shifts', async () => {
    const shiftN = await shiftsService.createShift(superAdminCaller, {
      site_code: 'SITE_A',
      name: 'N',
      start_time: '22:00',
      end_time: '06:00',
      duty_minutes: 480,
    });

    expect(shiftN.crosses_midnight).toBe(true);
    expect(shiftN.checkout_grace_minutes).toBe(360);
    expect(shiftN.ot_enabled).toBe(true);

    const shiftG = await shiftsService.createShift(superAdminCaller, {
      site_code: 'SITE_A',
      name: 'G',
      start_time: '09:00',
      end_time: '18:00',
      duty_minutes: 540,
      ot_enabled: false,
      ot_after_minutes: 540,
    });
    expect(shiftG.crosses_midnight).toBe(false);
    expect(shiftG.ot_enabled).toBe(false);
    expect(shiftG.duty_minutes).toBe(540);

    await expect(
      shiftsService.createShift(superAdminCaller, {
        site_code: 'SITE_A',
        name: 'g',
        start_time: '09:00',
        end_time: '18:00',
        duty_minutes: 540,
      }),
    ).rejects.toThrow(ConflictException);

    await shiftsService.setShiftActive(superAdminCaller, shiftG.id, false);
    const activeOnly = await shiftsService.listShifts(superAdminCaller, 'SITE_A', false);
    expect(activeOnly.map((s) => s.name)).toEqual(['N']);

    const withInactive = await shiftsService.listShifts(superAdminCaller, 'SITE_A', true);
    expect(withInactive).toHaveLength(2);
  });

  it('carries forward manpower figures, preserves history, and blocks past date edits', async () => {
    const shiftA = await shiftsService.createShift(superAdminCaller, {
      site_code: 'SITE_A',
      name: 'A',
      start_time: '06:00',
      end_time: '14:00',
      duty_minutes: 480,
    });

    const today = getTodayKolkata();
    const initial = await shiftsService.getManpower(supervisorCaller, 'SITE_A', today);
    expect(initial.shifts[0].approved_count).toBeNull();
    expect(initial.shifts[0].required_count).toBeNull();

    await expect(
      shiftsService.upsertManpower(supervisorCaller, {
        site_code: 'SITE_A',
        effective_from: '2020-01-01',
        entries: [{ shift_id: shiftA.id, approved_count: 5, required_count: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);

    await shiftsService.upsertManpower(supervisorCaller, {
      site_code: 'SITE_A',
      effective_from: today,
      entries: [{ shift_id: shiftA.id, approved_count: 10, required_count: 8 }],
    });

    const futureDate = '2099-01-10';
    const futureView = await shiftsService.getManpower(supervisorCaller, 'SITE_A', futureDate);
    expect(futureView.shifts[0].required_count).toBe(8);
    expect(futureView.shifts[0].effective_from).toBe(today);

    await shiftsService.upsertManpower(supervisorCaller, {
      site_code: 'SITE_A',
      effective_from: '2099-01-05',
      entries: [{ shift_id: shiftA.id, approved_count: 12, required_count: 0 }],
    });

    const beforeOverride = await shiftsService.getManpower(supervisorCaller, 'SITE_A', '2099-01-04');
    expect(beforeOverride.shifts[0].required_count).toBe(8);

    const afterOverride = await shiftsService.getManpower(supervisorCaller, 'SITE_A', '2099-01-10');
    expect(afterOverride.shifts[0].required_count).toBe(0);
    expect(afterOverride.shifts[0].effective_from).toBe('2099-01-05');

    const history = await shiftsService.getManpowerHistory(supervisorCaller, 'SITE_A');
    expect(history).toHaveLength(2);
  });

  it('blocks supervisor from viewing or editing manpower for unassigned sites', async () => {
    await shiftsService.createShift(superAdminCaller, {
      site_code: 'SITE_B',
      name: 'A',
      start_time: '06:00',
      end_time: '14:00',
      duty_minutes: 480,
    });

    await expect(
      shiftsService.getManpower(supervisorCaller, 'SITE_B', getTodayKolkata()),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      shiftsService.upsertManpower(supervisorCaller, {
        site_code: 'SITE_B',
        effective_from: getTodayKolkata(),
        entries: [{ shift_id: 1, approved_count: 5, required_count: 5 }],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('auto-provisions standard shifts by shift_name on upsertManpower and exposes available_presets', async () => {
    const today = getTodayKolkata();
    const empty = await shiftsService.getManpower(supervisorCaller, 'SITE_A', today);
    expect(empty.available_presets).toHaveLength(8);
    expect(empty.shifts).toHaveLength(0);

    const updated = await shiftsService.upsertManpower(supervisorCaller, {
      site_code: 'SITE_A',
      effective_from: today,
      entries: [
        { shift_name: 'C', required_count: 6 },
        { shift_name: 'Additional', required_count: 3 },
      ],
    });

    expect(updated.shifts).toHaveLength(2);
    const shiftC = updated.shifts.find((s) => s.name === 'C')!;
    expect(shiftC.start_time).toBe('22:00');
    expect(shiftC.end_time).toBe('06:00');
    expect(shiftC.crosses_midnight).toBe(true);
    expect(shiftC.required_count).toBe(6);

    const add = updated.shifts.find((s) => s.name === 'Additional')!;
    expect(add.start_time).toBe('00:00');
    expect(add.end_time).toBe('23:59');
    expect(add.ot_enabled).toBe(false);
    expect(add.required_count).toBe(3);

    // Carries forward to future dates automatically
    const nextWeek = await shiftsService.getManpower(supervisorCaller, 'SITE_A', '2099-02-01');
    expect(nextWeek.shifts.find((s) => s.name === 'C')?.required_count).toBe(6);
  });

  it('preloads 8 global shifts when listing without site_code and propagates edits to site copies', async () => {
    const globals = await shiftsService.listShifts(superAdminCaller, undefined, true);
    expect(globals).toHaveLength(8);
    expect(globals.map((g) => g.name).sort()).toEqual([
      'A',
      'Additional',
      'B',
      'C',
      'D',
      'G',
      'N',
      'Single',
    ]);

    const globalA = globals.find((g) => g.name === 'A')!;
    await shiftsService.upsertManpower(supervisorCaller, {
      site_code: 'SITE_A',
      effective_from: getTodayKolkata(),
      entries: [{ shift_name: 'A', required_count: 5 }],
    });

    await shiftsService.updateShift(superAdminCaller, globalA.id, {
      start_time: '06:30',
      end_time: '14:30',
    });

    const siteAShifts = await shiftsService.listShifts(superAdminCaller, 'SITE_A', true);
    const siteA = siteAShifts.find((s) => s.name === 'A')!;
    expect(siteA.start_time).toBe('06:30');
    expect(siteA.end_time).toBe('14:30');
  });
});
