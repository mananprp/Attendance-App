import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { AttendanceService, isOldAppVersion } from './attendance.service';
import {
  AttendancePunchEntity,
  PunchType,
  TimeSource,
} from '../../database/entities/attendance-punch.entity';
import {
  AttendanceDayEntity,
  AttendanceDayStatus,
} from '../../database/entities/attendance-day.entity';
import { SyncBatchEntity } from '../../database/entities/sync-batch.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { PunchSyncStatus } from './dto/sync-batch-response.dto';

describe('AttendanceService', () => {
  let service: AttendanceService;
  let punchRepo: any;
  let dayRepo: any;
  let syncBatchRepo: any;
  let photoRepo: any;
  let officeConfigRepo: any;
  let userRepo: any;

  beforeEach(async () => {
    punchRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto) => dto),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    dayRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto) => dto),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    syncBatchRepo = {
      create: jest.fn((dto) => dto),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    photoRepo = {
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ hash: 'active_photo_hash_123', version: 1 }),
      })),
      findOne: jest.fn(),
    };
    officeConfigRepo = {
      findOne: jest.fn().mockResolvedValue({ matchThreshold: 0.46 }),
      find: jest.fn().mockResolvedValue([]),
    };
    userRepo = {
      findOne: jest.fn().mockResolvedValue({ siteCode: 'DEFAULT_OFFICE' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AttendanceService,
        {
          provide: getRepositoryToken(AttendancePunchEntity),
          useValue: punchRepo,
        },
        {
          provide: getRepositoryToken(AttendanceDayEntity),
          useValue: dayRepo,
        },
        {
          provide: getRepositoryToken(SyncBatchEntity),
          useValue: syncBatchRepo,
        },
        {
          provide: getRepositoryToken(UserPhotoEntity),
          useValue: photoRepo,
        },
        {
          provide: getRepositoryToken(OfficeConfigEntity),
          useValue: officeConfigRepo,
        },
        {
          provide: getRepositoryToken(UserEntity),
          useValue: userRepo,
        },
      ],
    }).compile();

    service = module.get<AttendanceService>(AttendanceService);
  });

  describe('syncPunches', () => {
    it('should ignore attached multipart image files and store image_path as null for punches', async () => {
      punchRepo.findOne.mockResolvedValue(null);
      punchRepo.find.mockResolvedValue([
        { type: PunchType.IN, punchTimeUtc: new Date('2026-09-30T03:45:00.000Z'), timeUnverified: false },
      ]);
      dayRepo.findOne.mockResolvedValue(null);

      const punchWithImg = {
        ...punchIn,
        image_file_name: 'test_punch.jpg',
      };
      const batchJson = JSON.stringify([punchWithImg]);
      const mockFiles = [
        {
          fieldname: 'files',
          originalname: 'test_punch.jpg',
          buffer: Buffer.from('punch_image_bytes'),
        } as Express.Multer.File,
      ];

      const result = await service.syncPunches('EMP1001', batchJson, mockFiles);
      expect(result.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
      expect(punchRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          imagePath: null,
        }),
      );
    });

    const punchIn = {
      punch_uuid: '550e8400-e29b-41d4-a716-446655440001',
      user_id: 'EMP1001',
      date_local: '2026-09-30',
      type: 'IN',
      punch_time_utc: '2026-09-30T03:45:00.000Z',
      time_source: 'NTP',
      time_unverified: false,
      latitude: 28.61394,
      longitude: 77.209025,
      distance_m: 12.4,
      match_score: 0.8842,
    };

    const punchOut = {
      punch_uuid: '550e8400-e29b-41d4-a716-446655440002',
      user_id: 'EMP1001',
      date_local: '2026-09-30',
      type: 'OUT',
      punch_time_utc: '2026-09-30T12:30:00.000Z',
      time_source: 'NTP',
      time_unverified: false,
      latitude: 28.61394,
      longitude: 77.209025,
      distance_m: 14.1,
      match_score: 0.9125,
    };

    it('should accept new punches and update daily summary to COMPLETE', async () => {
      punchRepo.findOne.mockResolvedValue(null);
      punchRepo.find.mockResolvedValue([
        { type: PunchType.IN, punchTimeUtc: new Date('2026-09-30T03:45:00.000Z'), timeUnverified: false },
        { type: PunchType.OUT, punchTimeUtc: new Date('2026-09-30T12:30:00.000Z'), timeUnverified: false },
      ]);
      dayRepo.findOne.mockResolvedValue(null);

      const batchJson = JSON.stringify([punchIn, punchOut]);
      const result = await service.syncPunches('EMP1001', batchJson, []);

      expect(result.processed_count).toBe(2);
      expect(result.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
      expect(result.results[1].status).toBe(PunchSyncStatus.ACCEPTED);
      expect(dayRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'EMP1001',
          date: '2026-09-30',
          status: AttendanceDayStatus.COMPLETE,
          timeUnverified: false,
        }),
      );
    });

    it('should return DUPLICATE for already synced punches without failing the batch', async () => {
      punchRepo.findOne.mockResolvedValue({ punchUuid: punchIn.punch_uuid });
      const batchJson = JSON.stringify([punchIn]);

      const result = await service.syncPunches('EMP1001', batchJson, []);
      expect(result.results[0].status).toBe(PunchSyncStatus.DUPLICATE);
      expect(result.results[0].reason).toContain('already synced');
    });

    it('should mark day status MISSED_PUNCH if only IN punch exists', async () => {
      punchRepo.findOne.mockResolvedValue(null);
      punchRepo.find.mockResolvedValue([
        { type: PunchType.IN, punchTimeUtc: new Date('2026-09-30T03:45:00.000Z'), timeUnverified: false },
      ]);
      dayRepo.findOne.mockResolvedValue(null);

      const batchJson = JSON.stringify([punchIn]);
      await service.syncPunches('EMP1001', batchJson, []);

      expect(dayRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          status: AttendanceDayStatus.MISSED_PUNCH,
        }),
      );
    });

    it('should compute review flags and persist audit fields on punch sync', async () => {
      punchRepo.findOne.mockResolvedValue(null);
      punchRepo.find.mockResolvedValue([]);
      dayRepo.findOne.mockResolvedValue(null);

      const flaggedPunch = {
        ...punchIn,
        match_score: 0.48, // Threshold is 0.46, 0.48 < 0.46 + 0.05 -> FLAG_MARGINAL
        ref_photo_hash: 'different_hash_999', // Server has active_photo_hash_123 -> FLAG_REF_MISMATCH
        app_version: '1.0.0', // < 1.0.1 -> FLAG_OLD_APP
        frame_scores: '0.48,0.47,0.45',
        ref_user_id: 'EMP1001',
        ref_photo_version: 1,
      };

      const batchJson = JSON.stringify([flaggedPunch]);
      const result = await service.syncPunches('EMP1001', batchJson, []);

      expect(result.processed_count).toBe(1);
      expect(result.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
      expect(punchRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          matchScore: 0.48,
          frameScores: '0.48,0.47,0.45',
          appVersion: '1.0.0',
          refUserId: 'EMP1001',
          refPhotoHash: 'different_hash_999',
          refPhotoVersion: 1,
          reviewFlags: expect.stringContaining('FLAG_MARGINAL'),
        }),
      );
      expect(punchRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reviewFlags: expect.stringContaining('FLAG_REF_MISMATCH'),
        }),
      );
      expect(punchRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reviewFlags: expect.stringContaining('FLAG_OLD_APP'),
        }),
      );
    });

    it('should flag marginal when rawBest < threshold + 0.05 and not flag when rawBest is higher', async () => {
      punchRepo.findOne.mockResolvedValue(null);
      punchRepo.find.mockResolvedValue([]);
      dayRepo.findOne.mockResolvedValue(null);

      // Office threshold is 0.46. threshold + 0.05 = 0.51.
      // 1. [0.49, 0.47, 0.30] -> max is 0.49 < 0.51 -> FLAG_MARGINAL
      const marginalPunch = {
        ...punchIn,
        match_score: 0.85, // Calibrated high score
        frame_scores: '0.49,0.47,0.30',
        app_version: '1.0.1',
        ref_photo_hash: 'active_photo_hash_123',
      };

      const result1 = await service.syncPunches('EMP1001', JSON.stringify([marginalPunch]), []);
      expect(result1.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
      expect(punchRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          matchScoreRaw: 0.49,
          reviewFlags: 'FLAG_LOW_FRAME,FLAG_MARGINAL',
        }),
      );

      // 2. [0.70, 0.68, 0.60] -> max is 0.70 >= 0.51 -> NO FLAG_MARGINAL
      const goodPunch = {
        ...punchIn,
        punch_uuid: '550e8400-e29b-41d4-a716-446655440099',
        match_score: 0.95,
        frame_scores: '0.70,0.68,0.60',
        app_version: '1.0.1',
        ref_photo_hash: 'active_photo_hash_123',
      };

      const result2 = await service.syncPunches('EMP1001', JSON.stringify([goodPunch]), []);
      expect(result2.results[0].status).toBe(PunchSyncStatus.ACCEPTED);
      expect(punchRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          matchScoreRaw: 0.70,
          reviewFlags: null,
        }),
      );
    });

    it('should correctly evaluate isOldAppVersion', () => {
      expect(isOldAppVersion('1.0.0')).toBe(true);
      expect(isOldAppVersion(null)).toBe(true);
      expect(isOldAppVersion(undefined)).toBe(true);
      expect(isOldAppVersion('')).toBe(true);
      expect(isOldAppVersion('1.0.1')).toBe(false);
      expect(isOldAppVersion('1.1.0')).toBe(false);
      expect(isOldAppVersion('2.0.0')).toBe(false);
    });

    it('should throw BadRequestException on invalid batch JSON', async () => {
      await expect(
        service.syncPunches('EMP1001', 'not-valid-json', []),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getMonthlyAttendance', () => {
    it('should return monthly attendance days and punches', async () => {
      dayRepo.find.mockResolvedValue([
        {
          date: '2026-09-30',
          inTime: new Date('2026-09-30T03:45:00.000Z'),
          outTime: new Date('2026-09-30T12:30:00.000Z'),
          status: AttendanceDayStatus.COMPLETE,
          timeUnverified: false,
        },
      ]);
      punchRepo.find.mockResolvedValue([
        {
          punchUuid: '550e8400-e29b-41d4-a716-446655440001',
          userId: 'EMP1001',
          dateLocal: '2026-09-30',
          type: PunchType.IN,
          punchTimeUtc: new Date('2026-09-30T03:45:00.000Z'),
          timeSource: TimeSource.NTP,
          timeUnverified: false,
          latitude: 28.61394,
          longitude: 77.209025,
          distanceM: 12.4,
          matchScore: 0.8842,
          imagePath: '/uploads/punches/punch1.jpg',
        },
      ]);

      const result = await service.getMonthlyAttendance('EMP1001', '2026-09');
      expect(result.month).toBe('2026-09');
      expect(result.days.length).toBe(1);
      expect(result.days[0].status).toBe(AttendanceDayStatus.COMPLETE);
      expect(result.punches.length).toBe(1);
      expect(result.punches[0].image_file_name).toBe('punch1.jpg');
    });

    it('should throw BadRequestException if month format is invalid', async () => {
      await expect(
        service.getMonthlyAttendance('EMP1001', '2026-13'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.getMonthlyAttendance('EMP1001', 'invalid-month'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
