import { AttendanceService, isOldAppVersion } from './attendance.service';
import { PunchSyncStatus } from './dto/sync-batch-response.dto';
import { UserStatus } from '../../database/entities/user.entity';

describe('AttendanceService Phase D (D2 & D3)', () => {
  function buildService(opts: {
    accessibleSites?: string[] | null;
    settings?: Record<string, string>;
    siteThreshold?: number;
    targetUsers?: Record<string, { status: UserStatus; siteCode: string }>;
    existingByUuid?: Set<string>;
    existingSameDay?: Set<string>;
    throwOnSaveForUuid?: string;
  }) {
    const savedPunches: any[] = [];
    const settingsMap = new Map(Object.entries(opts.settings || {}));

    const punchRepository: any = {
      findOne: jest.fn(async ({ where }: any) => {
        if (where?.punchUuid && opts.existingByUuid?.has(where.punchUuid)) {
          return { punchUuid: where.punchUuid };
        }
        if (where?.userId && where?.dateLocal && where?.type) {
          const k = `${where.userId}|${where.dateLocal}|${where.type}`;
          if (opts.existingSameDay?.has(k)) return { punchUuid: 'existing' };
        }
        return null;
      }),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => {
        if (opts.throwOnSaveForUuid && v.punchUuid === opts.throwOnSaveForUuid) {
          throw new Error('Simulated DB constraint failure');
        }
        savedPunches.push(v);
        return v;
      }),
      find: jest.fn().mockResolvedValue([]),
    };

    const dayRepository: any = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };

    const syncBatchRepository: any = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };

    const photoRepository: any = {
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ version: 1, hash: 'hash-1', isActive: true }),
      })),
    };

    const officeConfigRepository: any = {
      findOne: jest.fn(async ({ where }: any) => ({
        officeId: where?.officeId || 'SITE_A',
        latitude: 28.5,
        longitude: 77.2,
        radiusM: 200,
        isActive: true,
        matchThreshold: opts.siteThreshold ?? 0.46,
      })),
      find: jest.fn().mockResolvedValue([]),
    };

    const userRepository: any = {
      findOne: jest.fn(async ({ where }: any) => {
        const u = opts.targetUsers?.[where?.userId];
        if (!u) {
          return { userId: where?.userId, status: UserStatus.ACTIVE, siteCode: 'SITE_A' };
        }
        return { userId: where.userId, status: u.status, siteCode: u.siteCode };
      }),
    };

    const userSiteRepository: any = {
      find: jest.fn().mockResolvedValue([]),
    };

    const permissionsService: any = {
      hasPermissions: jest.fn(async (_role: string, perms: string[]) => {
        if (perms.includes('scope.all_sites')) return opts.accessibleSites === null;
        return true;
      }),
    };

    const appSettingRepository: any = {
      find: jest.fn(async () =>
        Array.from(settingsMap.entries()).map(([settingKey, settingValue]) => ({
          settingKey,
          settingValue,
        })),
      ),
    };

    const dataSource: any = {
      transaction: jest.fn(async (cb: any) =>
        cb({
          getRepository: () => punchRepository,
        }),
      ),
    };

    const service = new AttendanceService(
      punchRepository,
      dayRepository,
      syncBatchRepository,
      photoRepository,
      officeConfigRepository,
      userRepository,
      userSiteRepository,
      undefined,
      permissionsService,
      appSettingRepository,
      dataSource,
    );

    // Override accessible site lookup when explicit array provided
    if (opts.accessibleSites !== undefined) {
      jest
        .spyOn(service as any, 'getAccessibleSiteCodesForCaller')
        .mockResolvedValue(opts.accessibleSites ? new Set(opts.accessibleSites) : null);
    }

    return { service, savedPunches };
  }

  const baseProxyItem = (overrides: Record<string, any> = {}) => ({
    punch_uuid: 'p-1',
    target_user_id: 'EMP101',
    site_code: 'SITE_A',
    date_local: '2026-12-09',
    type: 'IN',
    punch_time_utc: '2026-12-09T04:00:00.000Z',
    time_source: 'NTP',
    time_unverified: false,
    latitude: 28.5,
    longitude: 77.2,
    distance_m: 10,
    marker_latitude: 28.5,
    marker_longitude: 77.2,
    marker_distance_m: 10,
    match_score: 0.7,
    match_score_raw: 0.7,
    frame_scores: '0.68,0.70,0.72',
    ref_user_id: 'EMP101',
    ref_photo_hash: 'hash-1',
    ref_photo_version: 1,
    app_version: '1.2.1',
    ...overrides,
  });

  it('D2: forbidden site in the middle of a batch returns FORBIDDEN_SITE for that item and saves valid ones', async () => {
    const { service, savedPunches } = buildService({
      accessibleSites: ['SITE_A'],
      targetUsers: {
        EMP101: { status: UserStatus.ACTIVE, siteCode: 'SITE_A' },
        EMP102: { status: UserStatus.ACTIVE, siteCode: 'SITE_B' },
        EMP103: { status: UserStatus.ACTIVE, siteCode: 'SITE_A' },
      },
    });

    const resp = await service.syncProxyPunches(
      { userId: 'SUP1', name: 'Sup', role: 'SUPERVISOR', siteCode: 'SITE_A' },
      [
        baseProxyItem({ punch_uuid: 'p-ok-1', target_user_id: 'EMP101', ref_user_id: 'EMP101' }),
        baseProxyItem({ punch_uuid: 'p-bad-site', target_user_id: 'EMP102', site_code: 'SITE_B', ref_user_id: 'EMP102' }),
        baseProxyItem({ punch_uuid: 'p-ok-2', target_user_id: 'EMP103', ref_user_id: 'EMP103' }),
      ] as any,
    );

    expect(resp.results).toHaveLength(3);
    expect(resp.results[0]).toMatchObject({ punch_uuid: 'p-ok-1', status: PunchSyncStatus.ACCEPTED });
    expect(resp.results[1]).toMatchObject({
      punch_uuid: 'p-bad-site',
      status: PunchSyncStatus.REJECTED,
      code: 'FORBIDDEN_SITE',
    });
    expect(resp.results[2]).toMatchObject({ punch_uuid: 'p-ok-2', status: PunchSyncStatus.ACCEPTED });
    expect(savedPunches.map((p) => p.punchUuid)).toEqual(['p-ok-1', 'p-ok-2']);
  });

  it('D2: unexpected error on one item returns SERVER_ERROR and does not abort later items', async () => {
    const { service, savedPunches } = buildService({
      accessibleSites: ['SITE_A'],
      throwOnSaveForUuid: 'p-boom',
    });

    const resp = await service.syncProxyPunches(
      { userId: 'SUP1', name: 'Sup', role: 'SUPERVISOR', siteCode: 'SITE_A' },
      [
        baseProxyItem({ punch_uuid: 'p-boom', target_user_id: 'EMP101', ref_user_id: 'EMP101' }),
        baseProxyItem({ punch_uuid: 'p-good', target_user_id: 'EMP103', ref_user_id: 'EMP103' }),
      ] as any,
    );

    expect(resp.results[0]).toMatchObject({
      punch_uuid: 'p-boom',
      status: PunchSyncStatus.REJECTED,
      code: 'SERVER_ERROR',
    });
    expect(resp.results[1]).toMatchObject({ punch_uuid: 'p-good', status: PunchSyncStatus.ACCEPTED });
    expect(savedPunches.map((p) => p.punchUuid)).toEqual(['p-good']);
  });

  it('D3: proxy punches reject MISSING_SCORE, LOW_SCORE, and LOW_FRAME_SCORE (0.628, -0.029, 0.632)', async () => {
    const { service } = buildService({
      accessibleSites: ['SITE_A'],
      siteThreshold: 0.38,
    });

    const resp = await service.syncProxyPunches(
      { userId: 'SUP1', name: 'Sup', role: 'SUPERVISOR', siteCode: 'SITE_A' },
      [
        baseProxyItem({ punch_uuid: 'p-missing', match_score_raw: undefined, frame_scores: undefined }),
        baseProxyItem({ punch_uuid: 'p-low', match_score_raw: 0.31, frame_scores: '0.30,0.31,0.31' }),
        baseProxyItem({ punch_uuid: 'p-floor', match_score_raw: 0.632, frame_scores: '0.628,-0.029,0.632' }),
      ] as any,
    );

    expect(resp.results[0]).toMatchObject({ status: PunchSyncStatus.REJECTED, code: 'MISSING_SCORE' });
    expect(resp.results[1]).toMatchObject({ status: PunchSyncStatus.REJECTED, code: 'LOW_SCORE' });
    expect(resp.results[2]).toMatchObject({ status: PunchSyncStatus.REJECTED, code: 'LOW_FRAME_SCORE' });
  });

  it('D3: self punches flag FLAG_LOW_FRAME / FLAG_NO_SCORE by default, and reject when enforce_score_policy_self=true', async () => {
    const { service: flagService, savedPunches } = buildService({
      siteThreshold: 0.38,
      settings: { enforce_score_policy_self: 'false' },
    });

    const flagResp = await flagService.syncPunches('EMP101', [
      baseProxyItem({
        punch_uuid: 's-floor',
        match_score_raw: 0.632,
        frame_scores: '0.628,-0.029,0.632',
      }),
      baseProxyItem({
        punch_uuid: 's-noscore',
        match_score_raw: undefined,
        frame_scores: 'not-a-number',
      }),
    ] as any);

    expect(flagResp.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(flagResp.results[1].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(savedPunches[0].reviewFlags).toContain('FLAG_LOW_FRAME');
    expect(savedPunches[1].reviewFlags).toContain('FLAG_NO_SCORE');

    const { service: enforceService } = buildService({
      siteThreshold: 0.38,
      settings: { enforce_score_policy_self: 'true' },
    });

    const enforceResp = await enforceService.syncPunches('EMP101', [
      baseProxyItem({
        punch_uuid: 's-enforce-floor',
        match_score_raw: 0.632,
        frame_scores: '0.628,-0.029,0.632',
      }),
    ] as any);

    expect(enforceResp.results[0]).toMatchObject({
      status: PunchSyncStatus.REJECTED,
      code: 'LOW_FRAME_SCORE',
    });
  });

  it('D3: min_app_version_for_punch rejects punches on/after effective_from and allows pre-cutoff offline punches', async () => {
    const { service } = buildService({
      settings: {
        min_app_version_for_punch: '1.2.1',
        min_app_version_effective_from: '2026-12-09T03:00:00.000Z',
      },
    });

    const resp = await service.syncPunches('EMP101', [
      baseProxyItem({
        punch_uuid: 's-before-cutoff',
        app_version: '1.1.0',
        punch_time_utc: '2026-12-09T02:00:00.000Z',
      }),
      baseProxyItem({
        punch_uuid: 's-after-cutoff',
        app_version: '1.1.0',
        punch_time_utc: '2026-12-09T03:05:00.000Z',
      }),
      baseProxyItem({
        punch_uuid: 's-new-app',
        app_version: '1.2.1',
        punch_time_utc: '2026-12-09T03:05:00.000Z',
      }),
    ] as any);

    expect(resp.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(resp.results[1]).toMatchObject({
      status: PunchSyncStatus.REJECTED,
      code: 'APP_UPDATE_REQUIRED',
    });
    expect(resp.results[2].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(isOldAppVersion('1.1.0', '1.2.1')).toBe(true);
    expect(isOldAppVersion('1.2.1', '1.2.1')).toBe(false);
  });

  it('D2/Team: rejects duplicate IN with DUPLICATE_DAY_PUNCH but allows updating OUT on the same day', async () => {
    const { service, savedPunches } = buildService({
      accessibleSites: ['SITE_A'],
      existingSameDay: new Set([
        'EMP101|2026-12-09|IN',
        'EMP101|2026-12-09|OUT',
      ]),
    });

    const resp = await service.syncProxyPunches(
      { userId: 'SUP1', name: 'Sup', role: 'SUPERVISOR', siteCode: 'SITE_A' },
      [
        baseProxyItem({ punch_uuid: 'p-dup-in', type: 'IN', target_user_id: 'EMP101', ref_user_id: 'EMP101' }),
        baseProxyItem({ punch_uuid: 'p-upd-out', type: 'OUT', target_user_id: 'EMP101', ref_user_id: 'EMP101' }),
      ] as any,
    );

    expect(resp.results[0]).toMatchObject({ status: PunchSyncStatus.REJECTED, code: 'DUPLICATE_DAY_PUNCH' });
    expect(resp.results[1]).toMatchObject({ status: PunchSyncStatus.ACCEPTED });
    expect(savedPunches.map((p) => p.punchUuid)).toEqual(['p-upd-out']);
  });
});
