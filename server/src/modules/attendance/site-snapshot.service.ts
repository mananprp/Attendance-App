import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';

@Injectable()
export class SiteSnapshotService {
  private readonly logger = new Logger(SiteSnapshotService.name);

  constructor(
    @InjectRepository(SiteDailySnapshotEntity)
    private readonly snapshotRepo: Repository<SiteDailySnapshotEntity>,
    @InjectRepository(OfficeConfigEntity)
    private readonly officeConfigRepo: Repository<OfficeConfigEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(UserSiteEntity)
    private readonly userSiteRepo: Repository<UserSiteEntity>,
  ) {}

  static getCurrentIstDate(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }

  /**
   * Computes current assigned active employee counts per site and creates/updates
   * snapshot rows for [dateLocal]. When [overwriteExisting] is false, existing rows
   * are preserved so historical snapshots are never overwritten by later transfers.
   */
  async captureSnapshotsForDate(
    dateLocal: string,
    overwriteExisting = true,
  ): Promise<SiteDailySnapshotEntity[]> {
    const [sites, activeUsers, userSites, existing] = await Promise.all([
      this.officeConfigRepo.find(),
      this.userRepo.find({ where: { status: UserStatus.ACTIVE } }),
      this.userSiteRepo.find(),
      this.snapshotRepo.find({ where: { date: dateLocal } }),
    ]);

    const activeUserIds = new Set(activeUsers.map((u) => u.userId));
    const siteUsers = new Map<string, Set<string>>();

    for (const u of activeUsers) {
      if (!u.siteCode) continue;
      if (!siteUsers.has(u.siteCode)) siteUsers.set(u.siteCode, new Set());
      siteUsers.get(u.siteCode)!.add(u.userId);
    }

    for (const us of userSites) {
      if (!activeUserIds.has(us.userId)) continue;
      if (!siteUsers.has(us.siteCode)) siteUsers.set(us.siteCode, new Set());
      siteUsers.get(us.siteCode)!.add(us.userId);
    }

    const existingBySite = new Map(existing.map((e) => [e.siteCode, e]));
    const saved: SiteDailySnapshotEntity[] = [];

    for (const site of sites) {
      if (site.isActive === false) continue;
      const assignedCount = siteUsers.get(site.officeId)?.size ?? 0;
      const prev = existingBySite.get(site.officeId);

      if (prev && !overwriteExisting) {
        saved.push(prev);
        continue;
      }

      const entity = prev
        ? Object.assign(prev, {
            requiredManpower: site.requiredManpower ?? null,
            assignedCount,
          })
        : this.snapshotRepo.create({
            date: dateLocal,
            siteCode: site.officeId,
            requiredManpower: site.requiredManpower ?? null,
            assignedCount,
          });

      saved.push(await this.snapshotRepo.save(entity));
    }

    return saved;
  }

  async ensureSnapshotForDate(dateLocal: string): Promise<SiteDailySnapshotEntity[]> {
    return this.captureSnapshotsForDate(dateLocal, false);
  }

  // Nightly at 23:55 IST (18:25 UTC)
  @Cron('25 18 * * *')
  async runNightlySnapshot(): Promise<void> {
    const todayIst = SiteSnapshotService.getCurrentIstDate();
    try {
      const rows = await this.captureSnapshotsForDate(todayIst, true);
      this.logger.log(`Captured ${rows.length} site daily snapshots for ${todayIst}`);
    } catch (err: any) {
      this.logger.error(`Nightly snapshot job failed: ${err?.message || err}`);
    }
  }
}
