import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SiteSnapshotService } from './site-snapshot.service';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';

describe('SiteSnapshotService', () => {
  let service: SiteSnapshotService;
  let snapshotRepo: any;
  let officeRepo: any;
  let userRepo: any;
  let userSiteRepo: any;

  beforeEach(async () => {
    snapshotRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
    };
    officeRepo = {
      find: jest.fn().mockResolvedValue([
        { officeId: 'SITE_A', requiredManpower: 10, isActive: true },
      ]),
    };
    userRepo = {
      find: jest.fn().mockResolvedValue([
        { userId: 'U1', siteCode: 'SITE_A', status: UserStatus.ACTIVE },
        { userId: 'U2', siteCode: 'SITE_A', status: UserStatus.ACTIVE },
      ]),
    };
    userSiteRepo = {
      find: jest.fn().mockResolvedValue([
        { userId: 'U2', siteCode: 'SITE_A' }, // deduplicated with primary site
        { userId: 'U3', siteCode: 'SITE_A' }, // inactive user -> ignored
      ]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SiteSnapshotService,
        { provide: getRepositoryToken(SiteDailySnapshotEntity), useValue: snapshotRepo },
        { provide: getRepositoryToken(OfficeConfigEntity), useValue: officeRepo },
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
        { provide: getRepositoryToken(UserSiteEntity), useValue: userSiteRepo },
      ],
    }).compile();

    service = module.get<SiteSnapshotService>(SiteSnapshotService);
  });

  it('captures deduplicated active assigned manpower per site', async () => {
    const saved = await service.captureSnapshotsForDate('2026-12-08');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      date: '2026-12-08',
      siteCode: 'SITE_A',
      requiredManpower: 10,
      assignedCount: 2,
    });
  });

  it('preserves existing snapshot when overwriteExisting is false', async () => {
    const existing = { date: '2026-12-07', siteCode: 'SITE_A', requiredManpower: 8, assignedCount: 5 };
    snapshotRepo.find.mockResolvedValue([existing]);

    const res = await service.ensureSnapshotForDate('2026-12-07');
    expect(res).toEqual([existing]);
    expect(snapshotRepo.save).not.toHaveBeenCalled();
  });
});
