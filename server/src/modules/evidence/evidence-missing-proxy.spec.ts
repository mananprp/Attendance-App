import { EvidenceService } from './evidence.service';
import { PunchMethod } from '../../database/entities/attendance-punch.entity';

describe('EvidenceService missing proxy evidence job (D4)', () => {
  it('flags supervisor punches older than grace hours without evidence idempotently', async () => {
    const punch1 = {
      punchUuid: 'p-no-ev',
      method: PunchMethod.SUPERVISOR,
      reviewFlags: 'PROXY_PUNCH',
    };
    const punch2 = {
      punchUuid: 'p-already-flagged',
      method: PunchMethod.SUPERVISOR,
      reviewFlags: 'PROXY_PUNCH,FLAG_PROXY_NO_EVIDENCE',
    };

    const qb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([punch1, punch2]),
    };

    const punchRepo: any = {
      createQueryBuilder: jest.fn(() => qb),
      save: jest.fn(async (p) => p),
    };

    const settingsRepo: any = {
      find: jest.fn().mockResolvedValue([
        { settingKey: 'proxy_evidence_required', settingValue: 'true' },
        { settingKey: 'proxy_evidence_grace_hours', settingValue: '24' },
      ]),
    };

    const service = new EvidenceService(
      punchRepo,
      {} as any,
      {} as any,
      settingsRepo,
      {} as any,
      {} as any,
      {} as any,
    );

    const res = await service.flagMissingProxyEvidence(new Date('2026-12-10T12:00:00Z'));

    expect(res.flagged).toBe(1);
    expect(punchRepo.save).toHaveBeenCalledTimes(1);
    expect(punch1.reviewFlags).toBe('PROXY_PUNCH,FLAG_PROXY_NO_EVIDENCE');
    expect(punch2.reviewFlags).toBe('PROXY_PUNCH,FLAG_PROXY_NO_EVIDENCE');
  });

  it('does nothing when proxy_evidence_required is false', async () => {
    const punchRepo: any = {
      createQueryBuilder: jest.fn(),
    };
    const settingsRepo: any = {
      find: jest.fn().mockResolvedValue([
        { settingKey: 'proxy_evidence_required', settingValue: 'false' },
      ]),
    };

    const service = new EvidenceService(
      punchRepo,
      {} as any,
      {} as any,
      settingsRepo,
      {} as any,
      {} as any,
      {} as any,
    );

    const res = await service.flagMissingProxyEvidence();
    expect(res.flagged).toBe(0);
    expect(punchRepo.createQueryBuilder).not.toHaveBeenCalled();
  });
});
