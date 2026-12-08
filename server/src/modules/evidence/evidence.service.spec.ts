import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  EvidenceService,
  MAX_EVIDENCE_FRAME_BYTES,
  MAX_STOP_PHOTO_BYTES,
} from './evidence.service';
import { AttendancePunchEntity } from '../../database/entities/attendance-punch.entity';
import { PunchEvidenceEntity } from '../../database/entities/punch-evidence.entity';
import { TrackingStopEntity } from '../../database/entities/tracking-stop.entity';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
import {
  EvidenceAccessKind,
  EvidenceAccessLogEntity,
} from '../../database/entities/evidence-access-log.entity';
import { StorageService } from '../storage/storage.service';
import { PermissionsService } from '../permissions/permissions.service';

describe('EvidenceService', () => {
  let service: EvidenceService;
  let punchRepo: any;
  let evidenceRepo: any;
  let stopRepo: any;
  let settingsRepo: any;
  let accessLogRepo: any;
  let storageService: any;
  let permissionsService: any;

  beforeEach(async () => {
    punchRepo = { findOne: jest.fn() };
    evidenceRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((v) => ({ id: 1, ...v })),
      save: jest.fn(async (v) => v),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    stopRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn(async (v) => v),
    };
    settingsRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    accessLogRepo = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    storageService = {
      getPresignedPutUrl: jest.fn().mockResolvedValue('https://s3.example/put'),
      getPresignedGetUrl: jest.fn().mockResolvedValue('https://s3.example/get'),
      headObject: jest.fn().mockResolvedValue({ exists: true, contentType: 'image/jpeg', sizeBytes: 12000 }),
      deleteAllVersions: jest.fn().mockResolvedValue(undefined),
    };
    permissionsService = {
      resolveRoleAccess: jest.fn().mockResolvedValue({ permissions: [], captureEvidence: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EvidenceService,
        { provide: getRepositoryToken(AttendancePunchEntity), useValue: punchRepo },
        { provide: getRepositoryToken(PunchEvidenceEntity), useValue: evidenceRepo },
        { provide: getRepositoryToken(TrackingStopEntity), useValue: stopRepo },
        { provide: getRepositoryToken(AppSettingEntity), useValue: settingsRepo },
        { provide: getRepositoryToken(EvidenceAccessLogEntity), useValue: accessLogRepo },
        { provide: StorageService, useValue: storageService },
        { provide: PermissionsService, useValue: permissionsService },
      ],
    }).compile();

    service = module.get<EvidenceService>(EvidenceService);
  });

  it('refuses evidence upload URLs when role capture_evidence is disabled', async () => {
    punchRepo.findOne.mockResolvedValue({ punchUuid: 'p-1', userId: 'EMP1', punchTimeUtc: new Date() });
    permissionsService.resolveRoleAccess.mockResolvedValue({ permissions: [], captureEvidence: false });
    await expect(
      service.requestPunchEvidenceUploadUrls('EMP1', 'EMPLOYEE', 'p-1', [
        { frame_index: 1, size_bytes: 10000 },
      ]),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses evidence upload URLs for a punch owned by another user', async () => {
    punchRepo.findOne.mockResolvedValue({ punchUuid: 'p-1', userId: 'EMP2', punchTimeUtc: new Date() });
    await expect(
      service.requestPunchEvidenceUploadUrls('EMP1', 'EMPLOYEE', 'p-1', [
        { frame_index: 1, size_bytes: 10000 },
      ]),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects frames exceeding 300 KB', async () => {
    punchRepo.findOne.mockResolvedValue({ punchUuid: 'p-1', userId: 'EMP1', punchTimeUtc: new Date() });
    await expect(
      service.requestPunchEvidenceUploadUrls('EMP1', 'EMPLOYEE', 'p-1', [
        { frame_index: 1, size_bytes: MAX_EVIDENCE_FRAME_BYTES + 1 },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('deletes uploaded evidence object if HEAD size exceeds limit on confirm', async () => {
    const punchDate = new Date('2026-12-08T10:00:00Z');
    punchRepo.findOne.mockResolvedValue({ punchUuid: 'p-1', userId: 'EMP1', punchTimeUtc: punchDate });
    storageService.headObject.mockResolvedValue({
      exists: true,
      contentType: 'image/jpeg',
      sizeBytes: MAX_EVIDENCE_FRAME_BYTES + 50,
    });

    await expect(
      service.confirmPunchEvidence('EMP1', 'EMPLOYEE', 'p-1', [
        { frame_index: 1, key: 'punch-evidence/2026/12/p-1/frame-1.jpg', frame_score: 0.61 },
      ]),
    ).rejects.toThrow(BadRequestException);

    expect(storageService.deleteAllVersions).toHaveBeenCalledWith(
      'punch-evidence/2026/12/p-1/frame-1.jpg',
    );
  });

  it('allows proxy marker supervisor to upload evidence even when role capture_evidence is false', async () => {
    permissionsService.resolveRoleAccess.mockResolvedValue({ permissions: [], captureEvidence: false });
    settingsRepo.findOne = jest.fn().mockResolvedValue({
      settingKey: 'proxy_evidence_required',
      settingValue: 'true',
    });
    punchRepo.findOne.mockResolvedValue({
      punchUuid: 'p-proxy-1',
      userId: 'EMP1',
      method: 'SUPERVISOR',
      markedByUserId: 'SUP1',
      punchTimeUtc: new Date('2026-12-08T10:00:00Z'),
    });

    const res = await service.requestPunchEvidenceUploadUrls('SUP1', 'SUPERVISOR', 'p-proxy-1', [
      { frame_index: 1, size_bytes: 12000 },
    ]);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].key).toBe('punch-evidence/2026/12/p-proxy-1/frame-1.jpg');
  });

  it('enforces stop ownership and 1.5 MB limit for stop photos', async () => {
    stopRepo.findOne.mockResolvedValue({
      id: 'stop-1',
      sessionId: 'sess-1',
      arrivedAtUtc: new Date('2026-12-08T10:00:00Z'),
      session: { userId: 'SUP2' },
    });

    await expect(
      service.requestStopPhotoUploadUrl('SUP1', 'stop-1', 50000),
    ).rejects.toThrow(ForbiddenException);

    stopRepo.findOne.mockResolvedValue({
      id: 'stop-1',
      sessionId: 'sess-1',
      arrivedAtUtc: new Date('2026-12-08T10:00:00Z'),
      session: { userId: 'SUP1' },
    });

    await expect(
      service.requestStopPhotoUploadUrl('SUP1', 'stop-1', MAX_STOP_PHOTO_BYTES + 1),
    ).rejects.toThrow(BadRequestException);
  });

  it('logs access and returns presigned GET URLs for admin punch evidence', async () => {
    punchRepo.findOne.mockResolvedValue({ punchUuid: 'p-1', punchTimeUtc: new Date() });
    evidenceRepo.find.mockResolvedValue([
      { frameIndex: 1, frameScore: 0.62, sizeBytes: 42000, s3Key: 'punch-evidence/2026/12/p-1/frame-1.jpg' },
    ]);

    const res = await service.getPunchEvidenceForAdmin('EMP2001', 'p-1');
    expect(res.status).toBe('AVAILABLE');
    expect(res.frames).toHaveLength(1);
    expect(res.frames[0].url).toBe('https://s3.example/get');
    expect(accessLogRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserId: 'EMP2001',
        kind: EvidenceAccessKind.PUNCH_EVIDENCE,
        targetId: 'p-1',
      }),
    );
  });

  it('purges expired evidence and stop photos by deleting storage versions first', async () => {
    evidenceRepo.find.mockResolvedValue([{ id: 7, s3Key: 'punch-evidence/2026/01/p-old/frame-1.jpg' }]);
    stopRepo.find.mockResolvedValue([
      { id: 'stop-old', photoKey: 'stop-photos/2026/01/s1/stop-old.jpg', photoSize: 12000, photoUploadedAt: new Date() },
    ]);

    const result = await service.purgeEvidence('expired');
    expect(result).toEqual({
      mode: 'expired',
      deleted_evidence_frames: 1,
      deleted_stop_photos: 1,
    });
    expect(storageService.deleteAllVersions).toHaveBeenCalledTimes(2);
    expect(evidenceRepo.delete).toHaveBeenCalledWith({ id: 7 });
    expect(stopRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'stop-old', photoKey: null, photoSize: null, photoUploadedAt: null }),
    );
  });
});
