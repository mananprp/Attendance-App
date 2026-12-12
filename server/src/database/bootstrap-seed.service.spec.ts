import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { BootstrapSeedService } from './bootstrap-seed.service';
import { OfficeConfigEntity, UserEntity, UserStatus } from './entities';

describe('BootstrapSeedService', () => {
  const createMockDataSource = (opts: {
    officeCount: number;
    userCount: number;
    superAdminCount: number;
  }) => {
    const officeRepo = {
      count: jest.fn().mockResolvedValue(opts.officeCount),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
      createQueryBuilder: jest.fn(),
    };
    const userRepo = {
      count: jest.fn().mockImplementation(async (args?: any) => {
        if (args?.where?.role === 'SUPER_ADMIN') {
          return opts.superAdminCount;
        }
        return opts.userCount;
      }),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
      update: jest.fn(),
    };
    const dataSource = {
      getRepository: jest.fn((entity) => {
        if (entity === OfficeConfigEntity) return officeRepo;
        if (entity === UserEntity) return userRepo;
        throw new Error('Unexpected entity');
      }),
    } as unknown as DataSource;

    return { dataSource, officeRepo, userRepo };
  };

  it('does nothing in production mode even when AUTO_SEED=true and DB is empty', async () => {
    const { dataSource, officeRepo, userRepo } = createMockDataSource({
      officeCount: 0,
      userCount: 0,
      superAdminCount: 0,
    });
    const logger = { log: jest.fn(), warn: jest.fn() };

    await BootstrapSeedService.runStartup(
      dataSource,
      {
        NODE_ENV: 'production',
        AUTO_SEED: 'true',
        BOOTSTRAP_ADMIN_USER_ID: 'ADMIN_BOOT',
        BOOTSTRAP_ADMIN_PASSWORD: 'EnvOnlySecret!1',
      },
      logger,
    );

    expect(officeRepo.save).not.toHaveBeenCalled();
    expect(userRepo.save).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('No active SUPER_ADMIN user exists'),
    );
  });

  it('never modifies existing users or existing office thresholds when users and offices exist', async () => {
    const { dataSource, officeRepo, userRepo } = createMockDataSource({
      officeCount: 2,
      userCount: 5,
      superAdminCount: 1,
    });
    const logger = { log: jest.fn(), warn: jest.fn() };

    await BootstrapSeedService.runStartup(
      dataSource,
      {
        NODE_ENV: 'development',
        AUTO_SEED: 'true',
        BOOTSTRAP_ADMIN_USER_ID: 'EMP2001',
        BOOTSTRAP_ADMIN_PASSWORD: 'EnvOnlySecret!1',
      },
      logger,
    );

    expect(officeRepo.save).not.toHaveBeenCalled();
    expect(officeRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(userRepo.save).not.toHaveBeenCalled();
    expect(userRepo.update).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('creates a single SUPER_ADMIN once from env when DB is empty in non-production', async () => {
    const { dataSource, officeRepo, userRepo } = createMockDataSource({
      officeCount: 0,
      userCount: 0,
      superAdminCount: 1,
    });
    const logger = { log: jest.fn(), warn: jest.fn() };

    await BootstrapSeedService.runStartup(
      dataSource,
      {
        NODE_ENV: 'development',
        AUTO_SEED: 'true',
        BOOTSTRAP_ADMIN_USER_ID: 'EMP2001',
        BOOTSTRAP_ADMIN_PASSWORD: 'EnvOnlySecret!1',
      },
      logger,
    );

    expect(officeRepo.save).toHaveBeenCalledTimes(1);
    expect(userRepo.save).toHaveBeenCalledTimes(1);
    expect(userRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'EMP2001',
        role: 'SUPER_ADMIN',
        status: UserStatus.ACTIVE,
      }),
    );
  });

  it('contains no hard-coded password literals in non-test server source files', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const forbidden = ['Admin@123', 'Password@123', 'NewPassword@123'];
    const violations: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
          const content = fs.readFileSync(full, 'utf8');
          for (const lit of forbidden) {
            if (content.includes(lit)) {
              violations.push(`${path.relative(srcRoot, full)}: contains "${lit}"`);
            }
          }
        }
      }
    };

    walk(srcRoot);
    expect(violations).toEqual([]);
  });
});
