import { Logger } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import {
  OfficeConfigEntity,
  UserEntity,
  UserRole,
  UserStatus,
} from './entities';

export class BootstrapSeedService {
  private static readonly logger = new Logger(BootstrapSeedService.name);

  /**
   * Runs safe startup seeding (only when AUTO_SEED === 'true' and NODE_ENV !== 'production')
   * and logs a warning if no active SUPER_ADMIN user exists.
   * Never modifies existing users' roles/passwords or existing sites' thresholds.
   */
  static async runStartup(
    dataSource: DataSource,
    env: NodeJS.ProcessEnv = process.env,
    logger: Pick<Logger, 'log' | 'warn'> = BootstrapSeedService.logger,
  ): Promise<void> {
    const shouldSeed = env.AUTO_SEED === 'true' && env.NODE_ENV !== 'production';
    if (shouldSeed) {
      await BootstrapSeedService.seedIfEmpty(dataSource, env, logger);
    }

    try {
      const userRepo = dataSource.getRepository(UserEntity);
      const superAdminCount = await userRepo.count({
        where: { role: 'SUPER_ADMIN', status: UserStatus.ACTIVE },
      });
      if (superAdminCount === 0) {
        logger.warn(
          '[Bootstrap] No active SUPER_ADMIN user exists. Promote an admin via migration 008 or set BOOTSTRAP_ADMIN_USER_ID / BOOTSTRAP_ADMIN_PASSWORD in non-production with AUTO_SEED=true.',
        );
      }
    } catch (err) {
      logger.warn(
        `[Bootstrap] Could not verify SUPER_ADMIN presence: ${(err as Error).message}`,
      );
    }
  }

  static async seedIfEmpty(
    dataSource: DataSource,
    env: NodeJS.ProcessEnv = process.env,
    logger: Pick<Logger, 'log' | 'warn'> = BootstrapSeedService.logger,
  ): Promise<void> {
    if (env.NODE_ENV === 'production') {
      return;
    }

    try {
      const officeRepo = dataSource.getRepository(OfficeConfigEntity);
      const userRepo = dataSource.getRepository(UserEntity);

      const officeCount = await officeRepo.count();
      if (officeCount === 0) {
        logger.log('[AutoSeed] Initializing default office configuration...');
        await officeRepo.save(
          officeRepo.create({
            officeId: env.DEFAULT_OFFICE_ID || 'DEFAULT_OFFICE',
            name: env.DEFAULT_OFFICE_NAME || 'Headquarters',
            latitude: parseFloat(env.DEFAULT_OFFICE_LAT || '28.490293'),
            longitude: parseFloat(env.DEFAULT_OFFICE_LNG || '77.060544'),
            radiusM: parseInt(env.DEFAULT_OFFICE_RADIUS_M || '100', 10),
            timezone: env.DEFAULT_OFFICE_TIMEZONE || 'Asia/Kolkata',
            syncWindows: ['16:00', '00:00'],
            syncJitterMinutes: 30,
            matchThreshold: 0.46,
          }),
        );
      }

      const userCount = await userRepo.count();
      if (userCount === 0) {
        const adminUserId = (env.BOOTSTRAP_ADMIN_USER_ID || '').trim();
        const adminPassword = env.BOOTSTRAP_ADMIN_PASSWORD || '';
        if (!adminUserId || !adminPassword) {
          logger.warn(
            '[AutoSeed] Database has no users, but BOOTSTRAP_ADMIN_USER_ID / BOOTSTRAP_ADMIN_PASSWORD are not set. Skipping initial admin creation.',
          );
          return;
        }

        const passwordHash = await bcrypt.hash(adminPassword, 10);
        await userRepo.save(
          userRepo.create({
            userId: adminUserId,
            name: env.BOOTSTRAP_ADMIN_NAME || 'Super Admin',
            passwordHash,
            role: UserRole.SUPER_ADMIN,
            siteCode: env.DEFAULT_OFFICE_ID || 'DEFAULT_OFFICE',
            status: UserStatus.ACTIVE,
            photoChangeUsed: false,
          }),
        );
        logger.log(`[AutoSeed] Created initial SUPER_ADMIN user: ${adminUserId}`);
      }
    } catch (err) {
      logger.warn(
        `[AutoSeed] Auto-seed skipped or encountered error: ${(err as Error).message}`,
      );
    }
  }
}
