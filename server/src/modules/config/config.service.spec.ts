import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from './config.service';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';

describe('ConfigService - getAppVersion', () => {
  let service: ConfigService;
  let officeRepo: { findOne: jest.Mock; find: jest.Mock };
  const originalEnv = process.env;

  beforeEach(async () => {
    process.env = { ...originalEnv };
    officeRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConfigService,
        { provide: getRepositoryToken(OfficeConfigEntity), useValue: officeRepo },
        { provide: getRepositoryToken(UserEntity), useValue: {} },
        { provide: getRepositoryToken(UserSiteEntity), useValue: {} },
      ],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('returns defaults when DB and env vars are unset', async () => {
    delete process.env.APP_LATEST_VERSION_CODE;
    delete process.env.APP_LATEST_VERSION_NAME;
    delete process.env.APP_APK_DOWNLOAD_URL;
    delete process.env.APP_RELEASE_NOTES;

    await expect(service.getAppVersion()).resolves.toEqual({
      latest_version_code: 0,
      latest_version_name: '',
      apk_download_url: null,
      release_notes: null,
    });
  });

  it('prefers database release metadata over env vars', async () => {
    process.env.APP_LATEST_VERSION_CODE = '2';
    officeRepo.findOne.mockResolvedValue({
      officeId: 'DEFAULT_OFFICE',
      latestVersionCode: 4,
      latestVersionName: '1.0.3',
      apkDownloadUrl: 'https://github.com/mananprp/attendance-releases/releases/download/v1.0.3/app.apk',
      releaseNotes: 'From Admin UI',
    });

    await expect(service.getAppVersion()).resolves.toEqual({
      latest_version_code: 4,
      latest_version_name: '1.0.3',
      apk_download_url: 'https://github.com/mananprp/attendance-releases/releases/download/v1.0.3/app.apk',
      release_notes: 'From Admin UI',
    });
  });

  it('falls back to env vars when DB values are unset', async () => {
    process.env.APP_LATEST_VERSION_CODE = '3';
    process.env.APP_LATEST_VERSION_NAME = '1.0.2';
    process.env.APP_APK_DOWNLOAD_URL = 'https://github.com/mananprp/attendance-releases/releases/download/v1.0.2/app.apk';
    process.env.APP_RELEASE_NOTES = 'Vehicle trip fixes';

    await expect(service.getAppVersion()).resolves.toEqual({
      latest_version_code: 3,
      latest_version_name: '1.0.2',
      apk_download_url: 'https://github.com/mananprp/attendance-releases/releases/download/v1.0.2/app.apk',
      release_notes: 'Vehicle trip fixes',
    });
  });
});
