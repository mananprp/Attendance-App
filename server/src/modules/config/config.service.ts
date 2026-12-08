import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { AppConfigResponseDto, AppVersionResponseDto, OfficeSiteDto } from './dto/app-config-response.dto';

@Injectable()
export class ConfigService {
  constructor(
    @InjectRepository(OfficeConfigEntity)
    private readonly officeConfigRepository: Repository<OfficeConfigEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserSiteEntity)
    private readonly userSiteRepository: Repository<UserSiteEntity>,
  ) {}

  async getAppConfig(userId?: string): Promise<AppConfigResponseDto> {
    let siteCode = 'DEFAULT_OFFICE';
    const siteCodesSet = new Set<string>();

    if (userId) {
      const user = await this.userRepository.findOne({
        where: { userId },
        select: ['siteCode'],
      });
      if (user?.siteCode) {
        siteCode = user.siteCode;
        siteCodesSet.add(user.siteCode);
      }

      const userSites = await this.userSiteRepository.find({ where: { userId } });
      userSites.forEach((us) => siteCodesSet.add(us.siteCode));
    }

    if (siteCodesSet.size === 0) {
      siteCodesSet.add(siteCode);
    }

    const assignedSiteCodes = Array.from(siteCodesSet);
    const assignedOffices = await this.officeConfigRepository.find({
      where: { officeId: In(assignedSiteCodes) },
    });

    let config = assignedOffices.find((o) => o.officeId === siteCode) || assignedOffices[0];

    // Fallback to DEFAULT_OFFICE if specific site is not found
    if (!config) {
      config = await this.officeConfigRepository.findOne({
        where: { officeId: 'DEFAULT_OFFICE' },
      });
    }

    const assignedSitesDto: OfficeSiteDto[] = assignedOffices
      .filter((o) => o.isActive !== false)
      .map((o) => ({
        office_id: o.officeId,
        name: o.name,
        latitude: Number(o.latitude),
        longitude: Number(o.longitude),
        radius_m: o.radiusM,
      }));

    const minPairwiseConsistency = Number(process.env.MIN_PAIRWISE_CONSISTENCY) || 0.5;
    const minFrameFloorRatio = Number(process.env.MIN_FRAME_FLOOR_RATIO) || 0.75;

    if (config) {
      return {
        office_lat: Number(config.latitude),
        office_lng: Number(config.longitude),
        radius_m: config.radiusM,
        timezone: config.timezone,
        sync_windows: config.syncWindows,
        sync_jitter_minutes: config.syncJitterMinutes,
        match_threshold: Number(config.matchThreshold) || 0.38,
        min_frames_passing: 2,
        min_pairwise_consistency: minPairwiseConsistency,
        min_frame_floor_ratio: minFrameFloorRatio,
        max_failed_attempts: 3,
        cooldown_seconds: 60,
        assigned_sites: assignedSitesDto.length > 0 ? assignedSitesDto : undefined,
      };
    }

    // Default fallback if database has not yet been seeded
    return {
      office_lat: 28.490293,
      office_lng: 77.060544,
      radius_m: 100,
      timezone: 'Asia/Kolkata',
      sync_windows: ['16:00', '00:00'],
      sync_jitter_minutes: 30,
      match_threshold: 0.38,
      min_frames_passing: 2,
      min_pairwise_consistency: minPairwiseConsistency,
      min_frame_floor_ratio: minFrameFloorRatio,
      max_failed_attempts: 3,
      cooldown_seconds: 60,
      assigned_sites: assignedSitesDto.length > 0 ? assignedSitesDto : undefined,
    };
  }

  async getAppVersion(): Promise<AppVersionResponseDto> {
    let defaultOffice = await this.officeConfigRepository.findOne({
      where: { officeId: 'DEFAULT_OFFICE' },
    });
    if (!defaultOffice) {
      const all = await this.officeConfigRepository.find({ take: 1 });
      defaultOffice = all[0] ?? null;
    }

    const dbCode = defaultOffice?.latestVersionCode;
    const rawEnvCode = Number(process.env.APP_LATEST_VERSION_CODE || 0);
    const latestVersionCode =
      dbCode != null && dbCode > 0
        ? dbCode
        : Number.isFinite(rawEnvCode) && rawEnvCode > 0
          ? Math.floor(rawEnvCode)
          : 0;

    const latestVersionName =
      (defaultOffice?.latestVersionName || process.env.APP_LATEST_VERSION_NAME || '').trim();
    const apkDownloadUrl =
      (defaultOffice?.apkDownloadUrl || process.env.APP_APK_DOWNLOAD_URL || '').trim() || null;
    const releaseNotes =
      (defaultOffice?.releaseNotes || process.env.APP_RELEASE_NOTES || '').trim() || null;

    return {
      latest_version_code: latestVersionCode,
      latest_version_name: latestVersionName,
      apk_download_url: apkDownloadUrl,
      release_notes: releaseNotes,
    };
  }
}
