import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AdminService } from './admin.service';
import { UserEntity, UserRole } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { AttendancePunchEntity, LocationType, PunchType, TimeSource } from '../../database/entities/attendance-punch.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../permissions/permissions.service';

describe('AdminService - getAuditPunches', () => {
  let service: AdminService;
  let mockQb: {
    leftJoinAndSelect: jest.Mock;
    orderBy: jest.Mock;
    andWhere: jest.Mock;
    skip: jest.Mock;
    take: jest.Mock;
    getManyAndCount: jest.Mock;
    getMany: jest.Mock;
  };
  let userRepo: { find: jest.Mock };
  let userSiteRepo: { find: jest.Mock };
  let officeRepo: { find: jest.Mock };
  let punchRepo: { createQueryBuilder: jest.Mock };
  let photoRepo: { find: jest.Mock };

  const adminCaller: AuthenticatedUser = {
    userId: 'ADMIN001',
    role: UserRole.ADMIN,
  };

  beforeEach(async () => {
    mockQb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      getMany: jest.fn().mockResolvedValue([]),
    };

    userRepo = { find: jest.fn().mockResolvedValue([]) };
    userSiteRepo = { find: jest.fn().mockResolvedValue([]) };
    officeRepo = { find: jest.fn().mockResolvedValue([]) };
    punchRepo = { createQueryBuilder: jest.fn().mockReturnValue(mockQb) };
    photoRepo = { find: jest.fn().mockResolvedValue([]) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
        { provide: getRepositoryToken(UserSiteEntity), useValue: userSiteRepo },
        { provide: getRepositoryToken(OfficeConfigEntity), useValue: officeRepo },
        { provide: getRepositoryToken(AttendancePunchEntity), useValue: punchRepo },
        { provide: getRepositoryToken(UserPhotoEntity), useValue: photoRepo },
        {
          provide: PermissionsService,
          useValue: {
            roleExists: jest.fn().mockResolvedValue(true),
            hasPermissions: jest.fn(async (role: string) =>
              role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN,
            ),
          },
        },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
  });

  it('applies all filters and caps pagination limit at 1000', async () => {
    await service.getAuditPunches(
      {
        from_date: '2026-11-01',
        to_date: '2026-11-28',
        user_id: 'EMP001',
        site_code: 'SITE_A',
        type: 'IN',
        flagged_only: 'true',
        min_raw: 0.4,
        max_raw: 0.9,
        limit: 5000,
        offset: 20,
      },
      adminCaller,
    );

    expect(mockQb.andWhere).toHaveBeenCalledWith('p.dateLocal >= :fromDate', { fromDate: '2026-11-01' });
    expect(mockQb.andWhere).toHaveBeenCalledWith('p.dateLocal <= :toDate', { toDate: '2026-11-28' });
    expect(mockQb.andWhere).toHaveBeenCalledWith('p.userId = :userId', { userId: 'EMP001' });
    expect(mockQb.andWhere).toHaveBeenCalledWith('u.siteCode = :siteCode', { siteCode: 'SITE_A' });
    expect(mockQb.andWhere).toHaveBeenCalledWith('p.type = :type', { type: 'IN' });
    expect(mockQb.andWhere).toHaveBeenCalledWith('p.reviewFlags IS NOT NULL');
    expect(mockQb.andWhere).toHaveBeenCalledWith('p.matchScoreRaw >= :minRaw', { minRaw: 0.4 });
    expect(mockQb.andWhere).toHaveBeenCalledWith('p.matchScoreRaw <= :maxRaw', { maxRaw: 0.9 });
    expect(mockQb.skip).toHaveBeenCalledWith(20);
    expect(mockQb.take).toHaveBeenCalledWith(1000);
  });

  it('applies site scoping when caller is SUPERVISOR', async () => {
    const supCaller: AuthenticatedUser = {
      userId: 'SUP001',
      role: UserRole.SUPERVISOR,
      siteCode: 'SITE_A',
    };
    userSiteRepo.find.mockResolvedValue([{ userId: 'SUP001', siteCode: 'SITE_B' }]);

    await service.getAuditPunches({}, supCaller);

    expect(mockQb.andWhere).toHaveBeenCalledWith(
      '(u.siteCode IN (:...accessible) OR p.userId = :callerId)',
      {
        accessible: expect.arrayContaining(['SITE_A', 'SITE_B']),
        callerId: 'SUP001',
      },
    );
  });

  it('computes derived threshold, margin, ref_owner_mismatch, and ref_hash_matches_active_photo', async () => {
    const punchMismatch: Partial<AttendancePunchEntity> = {
      punchUuid: 'p-1',
      userId: 'EMP001',
      dateLocal: '2026-11-28',
      type: PunchType.IN,
      punchTimeUtc: new Date('2026-11-28T04:00:00.000Z'),
      locationType: LocationType.OFFICE,
      distanceM: 12.5,
      timeSource: TimeSource.NTP,
      timeUnverified: false,
      matchScore: 0.92,
      matchScoreRaw: 0.52,
      frameScores: '0.50,0.52,0.48',
      appVersion: '1.0.5',
      refUserId: 'EMP002', // mismatch!
      refPhotoHash: 'hash_old',
      refPhotoVersion: 1,
      reviewFlags: null,
      user: { userId: 'EMP001', name: 'Alice', siteCode: 'SITE_A' } as UserEntity,
    };

    const punchLegacyNulls: Partial<AttendancePunchEntity> = {
      punchUuid: 'p-2',
      userId: 'EMP002',
      dateLocal: '2026-11-28',
      type: PunchType.OUT,
      punchTimeUtc: new Date('2026-11-28T10:00:00.000Z'),
      locationType: LocationType.NEW_LOCATION,
      distanceM: 50,
      timeSource: TimeSource.DEVICE,
      timeUnverified: true,
      matchScore: 0.85,
      matchScoreRaw: null,
      frameScores: null,
      appVersion: null,
      refUserId: 'emp002', // same user case-insensitive
      refPhotoHash: null,
      refPhotoVersion: null,
      reviewFlags: 'FLAG_OLD_APP',
      user: { userId: 'EMP002', name: 'Bob', siteCode: 'SITE_UNKNOWN' } as UserEntity,
    };

    mockQb.getManyAndCount.mockResolvedValue([[punchMismatch, punchLegacyNulls], 2]);
    officeRepo.find.mockResolvedValue([
      { officeId: 'SITE_A', matchThreshold: 0.38 },
    ]);
    photoRepo.find.mockResolvedValue([
      { userId: 'EMP001', hash: 'HASH_ACTIVE_1', isActive: true },
      { userId: 'EMP002', hash: 'HASH_ACTIVE_2', isActive: true },
    ]);

    const res = await service.getAuditPunches({}, adminCaller);

    expect(res.total).toBe(2);
    expect(res.items).toHaveLength(2);

    const item1 = res.items[0];
    expect(item1.user_site_code).toBe('SITE_A');
    expect(item1.site_match_threshold).toBe(0.38);
    expect(item1.margin_over_threshold).toBe(0.14);
    expect(item1.ref_owner_mismatch).toBe(true);
    expect(item1.ref_hash_matches_active_photo).toBe(false);

    const item2 = res.items[1];
    expect(item2.site_match_threshold).toBe(0.46); // fallback
    expect(item2.margin_over_threshold).toBeNull();
    expect(item2.ref_owner_mismatch).toBe(false);
    expect(item2.ref_hash_matches_active_photo).toBeNull();
    expect(item2.review_flags).toEqual(['FLAG_OLD_APP']);
  });

  it('scopes custom roles without scope.all_sites to their assigned sites in getSites', async () => {
    const customRoleCaller: AuthenticatedUser = {
      userId: 'MGR01',
      role: 'SITE_MANAGER',
      siteCode: 'SITE_A',
    };

    userSiteRepo.find.mockResolvedValue([{ userId: 'MGR01', siteCode: 'SITE_A' }]);
    userRepo.find.mockResolvedValue([]);
    officeRepo.find.mockImplementation(async (opts?: any) => {
      if (opts?.where?.createdBy) return [];
      return [
        { officeId: 'SITE_A', name: 'Site A', latitude: 28.6, longitude: 77.2, radiusM: 100, timezone: 'Asia/Kolkata', matchThreshold: 0.46, isActive: true },
        { officeId: 'SITE_B', name: 'Site B', latitude: 28.7, longitude: 77.3, radiusM: 100, timezone: 'Asia/Kolkata', matchThreshold: 0.46, isActive: true },
      ];
    });

    const sites = await service.getSites(customRoleCaller);
    expect(sites.map((s) => s.office_id)).toEqual(['SITE_A']);
  });
});
