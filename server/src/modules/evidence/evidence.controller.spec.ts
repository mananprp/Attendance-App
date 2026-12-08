import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { EvidenceController } from './evidence.controller';
import { EvidenceService } from './evidence.service';
import { PermissionsService } from '../permissions/permissions.service';
import { PERMISSIONS_KEY } from '../../common/decorators/require-permissions.decorator';

describe('EvidenceController', () => {
  let controller: EvidenceController;
  let evidenceService: Partial<Record<keyof EvidenceService, jest.Mock>>;

  beforeEach(async () => {
    evidenceService = {
      purgeEvidence: jest.fn().mockResolvedValue({ mode: 'expired', deleted_evidence_frames: 0, deleted_stop_photos: 0 }),
      getPunchEvidenceForAdmin: jest.fn().mockResolvedValue({ status: 'NOT_CAPTURED', frames: [] }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EvidenceController],
      providers: [
        { provide: EvidenceService, useValue: evidenceService },
        { provide: PermissionsService, useValue: { hasPermissions: jest.fn().mockResolvedValue(true) } },
      ],
    }).compile();

    controller = module.get<EvidenceController>(EvidenceController);
  });

  it('requires correct permissions on evidence and stop photo endpoints', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, EvidenceController.prototype.requestStopPhotoUploadUrl)).toEqual(['tracking.use']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, EvidenceController.prototype.confirmStopPhoto)).toEqual(['tracking.use']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, EvidenceController.prototype.getPunchEvidenceForAdmin)).toEqual(['audit.view']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, EvidenceController.prototype.getRetentionSettings)).toEqual(['settings.manage']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, EvidenceController.prototype.updateRetentionSettings)).toEqual(['settings.manage']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, EvidenceController.prototype.purgeEvidence)).toEqual(['settings.manage']);
  });

  it('requires confirm === true on purgeEvidence', async () => {
    await expect(controller.purgeEvidence({ confirm: false })).rejects.toThrow(BadRequestException);
    expect(evidenceService.purgeEvidence).not.toHaveBeenCalled();
  });
});
