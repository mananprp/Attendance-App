import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ForbiddenException } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import {
  AttendancePunchEntity,
  PunchMethod,
  PunchType,
  TimeSource,
} from '../../database/entities/attendance-punch.entity';
import { AttendanceDayEntity, AttendanceDayStatus } from '../../database/entities/attendance-day.entity';
import { SyncBatchEntity } from '../../database/entities/sync-batch.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import {
  EvidenceAccessKind,
  EvidenceAccessLogEntity,
} from '../../database/entities/evidence-access-log.entity';
import { PermissionsService } from '../permissions/permissions.service';
import { PunchSyncStatus } from './dto/sync-batch-response.dto';

describe('AttendanceService - Proxy Attendance & Site Resolution', () => {
  let service: AttendanceService;
  let punchRepo: any;
  let dayRepo: any;
  let batchRepo: any;
  let photoRepo: any;
  let officeRepo: any;
  let userRepo: any;
  let userSiteRepo: any;
  let accessLogRepo: any;
  let permissionsService: any;

  const supervisor = { userId: 'SUP01', role: 'SUPERVISOR', siteCode: 'SITE_A' };

  beforeEach(async () => {
    punchRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    dayRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    batchRepo = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    const photoQb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({ version: 2, hash: 'hash-emp2', mimeType: 'image/jpeg', imageData: Buffer.from('jpg') }),
    };
    photoRepo = {
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(() => photoQb),
    };
    officeRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
    userRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
    };
    userSiteRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    accessLogRepo = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    permissionsService = {
      hasPermissions: jest.fn().mockResolvedValue(false),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AttendanceService,
        { provide: getRepositoryToken(AttendancePunchEntity), useValue: punchRepo },
        { provide: getRepositoryToken(AttendanceDayEntity), useValue: dayRepo },
        { provide: getRepositoryToken(SyncBatchEntity), useValue: batchRepo },
        { provide: getRepositoryToken(UserPhotoEntity), useValue: photoRepo },
        { provide: getRepositoryToken(OfficeConfigEntity), useValue: officeRepo },
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
        { provide: getRepositoryToken(UserSiteEntity), useValue: userSiteRepo },
        { provide: getRepositoryToken(EvidenceAccessLogEntity), useValue: accessLogRepo },
        { provide: PermissionsService, useValue: permissionsService },
      ],
    }).compile();

    service = module.get<AttendanceService>(AttendanceService);
  });

  it('rejects getProxyRoster for a site outside supervisor access', async () => {
    await expect(service.getProxyRoster(supervisor, 'SITE_OTHER')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('returns active site roster excluding caller and logs proxy photo access', async () => {
    userRepo.find.mockResolvedValue([
      { userId: 'SUP01', name: 'Sup', siteCode: 'SITE_A', status: UserStatus.ACTIVE },
      { userId: 'EMP02', name: 'Emp Two', siteCode: 'SITE_A', status: UserStatus.ACTIVE },
    ]);
    photoRepo.find.mockResolvedValue([{ userId: 'EMP02', version: 2, hash: 'h2', isActive: true }]);

    const roster = await service.getProxyRoster(supervisor, 'SITE_A');
    expect(roster.employees).toHaveLength(1);
    expect(roster.employees[0].user_id).toBe('EMP02');
    expect(roster.employees[0].has_photo).toBe(true);

    userRepo.findOne.mockResolvedValue({ userId: 'EMP02', siteCode: 'SITE_A', status: UserStatus.ACTIVE });
    const meta = await service.getProxyEmployeePhotoMeta(supervisor, 'EMP02');
    expect(meta.photo_hash).toBe('hash-emp2');
    expect(accessLogRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserId: 'SUP01',
        kind: EvidenceAccessKind.PROXY_PHOTO,
        targetId: 'EMP02',
      }),
    );
  });

  it('throws 403 when supervisor submits proxy punch for employee in another site', async () => {
    userRepo.findOne.mockResolvedValue({ userId: 'EMP99', siteCode: 'SITE_B', status: UserStatus.ACTIVE });
    await expect(
      service.syncProxyPunches(supervisor, [
        {
          punch_uuid: '550e8400-e29b-41d4-a716-446655440001',
          user_id: 'EMP99',
          target_user_id: 'EMP99',
          site_code: 'SITE_A',
          date_local: '2026-12-08',
          type: PunchType.IN,
          punch_time_utc: '2026-12-08T04:00:00.000Z',
          time_source: TimeSource.NTP,
          time_unverified: false,
          latitude: 28.6,
          longitude: 77.2,
          distance_m: 10,
          match_score: 0.9,
          marker_latitude: 28.6,
          marker_longitude: 77.2,
        },
      ]),
    ).rejects.toThrow(ForbiddenException);
  });

  it('accepts valid proxy punch, sets SUPERVISOR method, PROXY_PUNCH flag, and day siteCode', async () => {
    userRepo.findOne.mockResolvedValue({ userId: 'EMP02', siteCode: 'SITE_A', status: UserStatus.ACTIVE });
    officeRepo.findOne.mockResolvedValue({
      officeId: 'SITE_A',
      latitude: 28.6,
      longitude: 77.2,
      radiusM: 100,
      matchThreshold: 0.38,
      isActive: true,
    });
    punchRepo.find.mockResolvedValue([
      {
        punchUuid: '550e8400-e29b-41d4-a716-446655440002',
        userId: 'EMP02',
        dateLocal: '2026-12-08',
        type: PunchType.IN,
        punchTimeUtc: new Date('2026-12-08T04:00:00.000Z'),
        siteCode: 'SITE_A',
        shiftType: 'GENERAL',
        timeUnverified: false,
      },
    ]);

    const res = await service.syncProxyPunches(supervisor, [
      {
        punch_uuid: '550e8400-e29b-41d4-a716-446655440002',
        user_id: 'EMP02',
        target_user_id: 'EMP02',
        site_code: 'SITE_A',
        date_local: '2026-12-08',
        type: PunchType.IN,
        punch_time_utc: '2026-12-08T04:00:00.000Z',
        time_source: TimeSource.NTP,
        time_unverified: false,
        latitude: 28.6,
        longitude: 77.2,
        distance_m: 5,
        match_score: 0.92,
        match_score_raw: 0.61,
        ref_user_id: 'EMP02',
        ref_photo_hash: 'hash-emp2',
        marker_latitude: 28.6,
        marker_longitude: 77.2,
      },
    ]);

    expect(res.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
    expect(punchRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'EMP02',
        method: PunchMethod.SUPERVISOR,
        markedByUserId: 'SUP01',
        siteCode: 'SITE_A',
        reviewFlags: expect.stringContaining('PROXY_PUNCH'),
      }),
    );
    expect(dayRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'EMP02',
        siteCode: 'SITE_A',
      }),
    );
  });

  it('rejects duplicate IN punch for same target employee and date', async () => {
    userRepo.findOne.mockResolvedValue({ userId: 'EMP02', siteCode: 'SITE_A', status: UserStatus.ACTIVE });
    officeRepo.findOne.mockResolvedValue({
      officeId: 'SITE_A',
      latitude: 28.6,
      longitude: 77.2,
      radiusM: 100,
      matchThreshold: 0.38,
      isActive: true,
    });
    // First findOne (by punchUuid) -> null; second findOne (same type on date) -> existing
    punchRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ punchUuid: 'existing-in-uuid', type: PunchType.IN });

    const res = await service.syncProxyPunches(supervisor, [
      {
        punch_uuid: '550e8400-e29b-41d4-a716-446655440003',
        user_id: 'EMP02',
        target_user_id: 'EMP02',
        site_code: 'SITE_A',
        date_local: '2026-12-08',
        type: PunchType.IN,
        punch_time_utc: '2026-12-08T04:05:00.000Z',
        time_source: TimeSource.NTP,
        time_unverified: false,
        latitude: 28.6,
        longitude: 77.2,
        distance_m: 5,
        match_score: 0.92,
        ref_user_id: 'EMP02',
        marker_latitude: 28.6,
        marker_longitude: 77.2,
      },
    ]);

    expect(res.results[0].status).toBe(PunchSyncStatus.REJECTED);
  });
});
