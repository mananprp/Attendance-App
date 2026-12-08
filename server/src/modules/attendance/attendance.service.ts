import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  HttpException,
  HttpStatus,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, In } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import * as path from 'path';
import {
  AttendancePunchEntity,
  PunchType,
  TimeSource,
  LocationType,
  PunchMethod,
} from '../../database/entities/attendance-punch.entity';
import {
  AttendanceDayEntity,
  AttendanceDayStatus,
} from '../../database/entities/attendance-day.entity';
import {
  SyncBatchEntity,
  SyncBatchStatus,
} from '../../database/entities/sync-batch.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import {
  EvidenceAccessKind,
  EvidenceAccessLogEntity,
} from '../../database/entities/evidence-access-log.entity';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../permissions/permissions.service';
import { SyncPunchItemDto } from './dto/sync-punch-item.dto';
import {
  ProxyEmployeePhotoMetaDto,
  ProxyRosterResponseDto,
  ProxySyncPunchItemDto,
} from './dto/proxy-attendance.dto';
import {
  SyncBatchResponseDto,
  PunchSyncStatus,
  PunchSyncResultDto,
} from './dto/sync-batch-response.dto';
import {
  MonthlyAttendanceResponseDto,
  DaySummaryDto,
} from './dto/monthly-attendance-response.dto';

export function isOldAppVersion(version?: string | null): boolean {
  if (!version || typeof version !== 'string') return true;
  const parts = version.trim().split('.').map((p) => parseInt(p, 10) || 0);
  const minParts = [1, 0, 1];
  for (let i = 0; i < minParts.length; i++) {
    const v = parts[i] || 0;
    const m = minParts[i];
    if (v < m) return true;
    if (v > m) return false;
  }
  return false;
}

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);
  private readonly photoAccessCounts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    @InjectRepository(AttendancePunchEntity)
    private readonly punchRepository: Repository<AttendancePunchEntity>,
    @InjectRepository(AttendanceDayEntity)
    private readonly dayRepository: Repository<AttendanceDayEntity>,
    @InjectRepository(SyncBatchEntity)
    private readonly syncBatchRepository: Repository<SyncBatchEntity>,
    @InjectRepository(UserPhotoEntity)
    private readonly photoRepository: Repository<UserPhotoEntity>,
    @InjectRepository(OfficeConfigEntity)
    private readonly officeConfigRepository: Repository<OfficeConfigEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @Optional()
    @InjectRepository(UserSiteEntity)
    private readonly userSiteRepository?: Repository<UserSiteEntity>,
    @Optional()
    @InjectRepository(EvidenceAccessLogEntity)
    private readonly accessLogRepository?: Repository<EvidenceAccessLogEntity>,
    @Optional()
    private readonly permissionsService?: PermissionsService,
  ) {}

  private calculateDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371000;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private resolveShiftType(rawShift: string | undefined, punchTimeUtc: string): string {
    const cleaned = (rawShift || '').trim().toUpperCase();
    let resolvedShiftType = ['GENERAL', 'EVENING', 'NIGHT'].includes(cleaned) ? cleaned : '';
    if (!resolvedShiftType || resolvedShiftType === 'GENERAL') {
      const punchDate = new Date(punchTimeUtc);
      const istHour = parseInt(
        new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: 'numeric',
          hour12: false,
        }).format(punchDate),
        10,
      );
      if (istHour >= 13 && istHour <= 18) {
        resolvedShiftType = 'EVENING';
      } else if (istHour >= 19 || istHour < 6) {
        resolvedShiftType = 'NIGHT';
      } else {
        resolvedShiftType = 'GENERAL';
      }
    }
    return resolvedShiftType;
  }

  private extractRawBestScore(item: SyncPunchItemDto): number | null {
    if (typeof item.match_score_raw === 'number' && !isNaN(item.match_score_raw)) {
      return item.match_score_raw;
    }
    if (item.frame_scores && typeof item.frame_scores === 'string') {
      const parsedScores = item.frame_scores
        .split(',')
        .map((s) => parseFloat(s.trim()))
        .filter((n) => !isNaN(n));
      if (parsedScores.length > 0) {
        return Math.max(...parsedScores);
      }
    }
    return null;
  }

  private async resolveSiteCodeForSelfPunch(
    userId: string,
    primarySiteCode: string,
    latitude: number,
    longitude: number,
  ): Promise<string> {
    const siteCodes = new Set<string>();
    if (primarySiteCode) siteCodes.add(primarySiteCode);
    if (this.userSiteRepository) {
      const assigned = await this.userSiteRepository.find({ where: { userId } });
      assigned.forEach((a) => siteCodes.add(a.siteCode));
    }

    const codes = Array.from(siteCodes);
    if (codes.length === 0) return 'DEFAULT_OFFICE';

    const offices = await this.officeConfigRepository.find({
      where: { officeId: In(codes) },
    });

    let nearestWithinRadius: { officeId: string; dist: number } | null = null;
    for (const office of offices) {
      if (office.isActive === false) continue;
      const dist = this.calculateDistanceMeters(
        latitude,
        longitude,
        Number(office.latitude),
        Number(office.longitude),
      );
      if (dist <= Number(office.radiusM || 100)) {
        if (!nearestWithinRadius || dist < nearestWithinRadius.dist) {
          nearestWithinRadius = { officeId: office.officeId, dist };
        }
      }
    }

    return nearestWithinRadius?.officeId || primarySiteCode || 'DEFAULT_OFFICE';
  }

  async syncPunches(
    userId: string,
    batchJsonStr: string,
    files: Express.Multer.File[] = [],
  ): Promise<SyncBatchResponseDto> {
    if (!batchJsonStr) {
      throw new BadRequestException({
        code: 'INVALID_PAYLOAD',
        message: 'batch_json is required.',
      });
    }

    let items: SyncPunchItemDto[];
    try {
      items = typeof batchJsonStr === 'string' ? JSON.parse(batchJsonStr) : batchJsonStr;
    } catch {
      throw new BadRequestException({
        code: 'INVALID_JSON',
        message: 'batch_json must be a valid JSON array string.',
      });
    }

    if (!Array.isArray(items)) {
      throw new BadRequestException({
        code: 'INVALID_PAYLOAD',
        message: 'batch_json must be an array of punch items.',
      });
    }

    const batchId = uuidv4();
    const results: PunchSyncResultDto[] = [];
    const affectedDates = new Set<string>();

    // Fetch user context for review flags audit
    const activePhoto = await this.photoRepository
      .createQueryBuilder('photo')
      .where('photo.userId = :userId AND photo.isActive = :isActive', { userId, isActive: true })
      .orderBy('photo.version', 'DESC')
      .getOne();

    const user = await this.userRepository.findOne({ where: { userId } });
    const officeConfig = user?.siteCode
      ? await this.officeConfigRepository.findOne({ where: { officeId: user.siteCode } })
      : await this.officeConfigRepository.findOne({ where: { officeId: 'DEFAULT_OFFICE' } });
    const threshold = officeConfig?.matchThreshold ? Number(officeConfig.matchThreshold) : 0.46;

    // 1. Create and persist initial batch audit record first (to satisfy FK constraint)
    const batchEntity = this.syncBatchRepository.create({
      batchId,
      userId,
      recordsCount: items.length,
      status: SyncBatchStatus.SUCCESS,
    });
    await this.syncBatchRepository.save(batchEntity);

    // We accept files for backward compatibility with older clients, but no longer write them

    for (const item of items) {
      if (!item.punch_uuid || !item.date_local || !item.type || !item.punch_time_utc) {
        results.push({
          punch_uuid: item.punch_uuid || 'unknown',
          status: PunchSyncStatus.REJECTED,
          reason: 'Missing required punch fields.',
        });
        continue;
      }

      // Check for duplicate punch
      const existingPunch = await this.punchRepository.findOne({
        where: { punchUuid: item.punch_uuid },
      });

      if (existingPunch) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.DUPLICATE,
          reason: 'Punch record already synced',
        });
        continue;
      }

      // We no longer store punch images on disk or in DB; punch image uploads are safely ignored
      const imagePath: string | null = null;

      const rawLocType = (item.location_type || (item as any).locationType || '').toString().trim().toUpperCase();
      const resolvedLocType = rawLocType === 'NEW_LOCATION' ? LocationType.NEW_LOCATION : LocationType.OFFICE;
      const resolvedShiftType = this.resolveShiftType(
        (item.shift_type || (item as any).shiftType || '').toString(),
        item.punch_time_utc,
      );

      // Persist punch
      if (item.ref_user_id && item.ref_user_id.toUpperCase() !== userId.toUpperCase()) {
        this.logger.warn(
          `REFERENCE_MISMATCH: Punch ${item.punch_uuid} for user ${userId} used reference owner ${item.ref_user_id}`,
        );
      }

      const rawBest = this.extractRawBestScore(item);
      const resolvedSiteCode = await this.resolveSiteCodeForSelfPunch(
        userId,
        user?.siteCode || 'DEFAULT_OFFICE',
        item.latitude,
        item.longitude,
      );

      // Compute review flags (flag only, never reject, so offline punches always sync)
      const flags: string[] = [];
      if (rawBest !== null && rawBest < threshold + 0.05) {
        flags.push('FLAG_MARGINAL');
      }
      if (item.ref_photo_hash && activePhoto?.hash && item.ref_photo_hash !== activePhoto.hash) {
        flags.push('FLAG_REF_MISMATCH');
      }
      if (isOldAppVersion(item.app_version)) {
        flags.push('FLAG_OLD_APP');
      }
      const reviewFlags = flags.length > 0 ? flags.join(',') : null;

      const punchEntity = this.punchRepository.create({
        punchUuid: item.punch_uuid,
        userId: userId,
        dateLocal: item.date_local,
        type: item.type as PunchType,
        locationType: resolvedLocType,
        shiftType: resolvedShiftType,
        punchTimeUtc: new Date(item.punch_time_utc),
        timeSource: (item.time_source as TimeSource) || TimeSource.NTP,
        timeUnverified: Boolean(item.time_unverified),
        latitude: item.latitude,
        longitude: item.longitude,
        distanceM: item.distance_m,
        matchScore: item.match_score,
        matchScoreRaw: rawBest,
        imagePath,
        syncBatchId: batchId,
        frameScores: item.frame_scores || null,
        appVersion: item.app_version || null,
        refUserId: item.ref_user_id || null,
        refPhotoHash: item.ref_photo_hash || null,
        refPhotoVersion: item.ref_photo_version != null ? Number(item.ref_photo_version) : null,
        reviewFlags,
        siteCode: resolvedSiteCode,
        method: PunchMethod.SELF,
      });

      await this.punchRepository.save(punchEntity);
      affectedDates.add(item.date_local);

      results.push({
        punch_uuid: item.punch_uuid,
        status: PunchSyncStatus.ACCEPTED,
        reason: null,
      });
    }

    // Recalculate daily summary for affected dates
    for (const dateLocal of affectedDates) {
      await this.recalculateDaySummary(userId, dateLocal);
    }

    // Update batch status if any rejected
    const hasRejected = results.some((r) => r.status === PunchSyncStatus.REJECTED);
    const hasAccepted = results.some((r) => r.status === PunchSyncStatus.ACCEPTED);
    if (hasRejected && hasAccepted) {
      batchEntity.status = SyncBatchStatus.PARTIAL;
      await this.syncBatchRepository.save(batchEntity);
    } else if (hasRejected && !hasAccepted) {
      batchEntity.status = SyncBatchStatus.FAILED;
      await this.syncBatchRepository.save(batchEntity);
    }

    return {
      batch_id: batchId,
      processed_count: items.length,
      results,
    };
  }

  async recalculateDaySummary(userId: string, dateLocal: string): Promise<void> {
    const punches = await this.punchRepository.find({
      where: { userId, dateLocal },
      order: { punchTimeUtc: 'ASC' },
    });

    const inPunches = punches.filter((p) => p.type === PunchType.IN);
    const outPunches = punches.filter((p) => p.type === PunchType.OUT);

    const firstIn = inPunches.length > 0 ? inPunches[0].punchTimeUtc : null;
    const lastOut = outPunches.length > 0 ? outPunches[outPunches.length - 1].punchTimeUtc : null;
    const shiftType = inPunches.length > 0 && inPunches[0].shiftType ? inPunches[0].shiftType : 'GENERAL';

    // Calculate cutoff in IST
    const [year, month, day] = dateLocal.split('-').map(Number);
    const nextDayDate = new Date(Date.UTC(year, month - 1, day + 1));
    let cutoffHourIst = 3; // General: 03:00 AM next day
    if (shiftType === 'EVENING') cutoffHourIst = 6; // Evening: 06:00 AM next day
    if (shiftType === 'NIGHT') cutoffHourIst = 12; // Night: 12:00 PM noon next day

    // Cutoff in UTC: IST is UTC + 5:30 -> UTC = IST - 5:30
    const cutoffUtcMs = Date.UTC(
      nextDayDate.getUTCFullYear(),
      nextDayDate.getUTCMonth(),
      nextDayDate.getUTCDate(),
      cutoffHourIst,
      0,
      0
    ) - (5.5 * 3600 * 1000);

    const nowUtcMs = Date.now();

    let status = AttendanceDayStatus.NO_RECORD;
    if (firstIn && lastOut) {
      status = AttendanceDayStatus.COMPLETE;
    } else if (firstIn || lastOut) {
      if (nowUtcMs > cutoffUtcMs) {
        status = AttendanceDayStatus.MISSED_PUNCH;
      } else {
        status = AttendanceDayStatus.NO_RECORD; // still active
      }
    }

    const timeUnverified = punches.some((p) => p.timeUnverified);
    const resolvedDaySiteCode =
      inPunches[0]?.siteCode ||
      punches[0]?.siteCode ||
      (await this.userRepository.findOne({ where: { userId }, select: ['siteCode'] }))?.siteCode ||
      null;

    let dayRecord = await this.dayRepository.findOne({
      where: { userId, date: dateLocal },
    });

    if (!dayRecord) {
      dayRecord = this.dayRepository.create({
        userId,
        date: dateLocal,
        inTime: firstIn,
        outTime: lastOut,
        status,
        timeUnverified,
        shiftType,
        siteCode: resolvedDaySiteCode,
      });
    } else {
      dayRecord.inTime = firstIn;
      dayRecord.outTime = lastOut;
      dayRecord.status = status;
      dayRecord.timeUnverified = timeUnverified;
      dayRecord.shiftType = shiftType;
      dayRecord.siteCode = resolvedDaySiteCode;
    }

    await this.dayRepository.save(dayRecord);
  }

  private async getAccessibleSiteCodesForCaller(
    caller: AuthenticatedUser,
  ): Promise<Set<string> | null> {
    if (this.permissionsService) {
      const allSites = await this.permissionsService.hasPermissions(caller.role, ['scope.all_sites']);
      if (allSites) return null;
    } else if (caller.role === 'ADMIN' || caller.role === 'SUPER_ADMIN') {
      return null;
    }

    const codes = new Set<string>();
    if (caller.siteCode) codes.add(caller.siteCode);
    if (this.userSiteRepository) {
      const assigned = await this.userSiteRepository.find({ where: { userId: caller.userId } });
      assigned.forEach((a) => codes.add(a.siteCode));
    }
    const created = await this.officeConfigRepository.find({ where: { createdBy: caller.userId } });
    created.forEach((s) => codes.add(s.officeId));
    return codes;
  }

  private async getUserAssignedSiteCodes(user: UserEntity): Promise<Set<string>> {
    const sites = new Set<string>();
    if (user.siteCode) sites.add(user.siteCode);
    if (this.userSiteRepository) {
      const rows = await this.userSiteRepository.find({ where: { userId: user.userId } });
      rows.forEach((r) => sites.add(r.siteCode));
    }
    return sites;
  }

  private enforcePhotoRateLimit(callerUserId: string) {
    const now = Date.now();
    const rec = this.photoAccessCounts.get(callerUserId);
    if (!rec || now > rec.resetAt) {
      this.photoAccessCounts.set(callerUserId, { count: 1, resetAt: now + 60_000 });
      return;
    }
    rec.count += 1;
    if (rec.count > 120) {
      throw new HttpException(
        { code: 'RATE_LIMITED', message: 'Too many employee photo requests. Please wait a minute.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async getProxyRoster(
    caller: AuthenticatedUser,
    siteCode: string,
  ): Promise<ProxyRosterResponseDto> {
    if (!siteCode) {
      throw new BadRequestException({ code: 'SITE_CODE_REQUIRED', message: 'site_code is required.' });
    }

    const accessible = await this.getAccessibleSiteCodesForCaller(caller);
    if (accessible && !accessible.has(siteCode)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SITE',
        message: 'You do not have access to this site.',
      });
    }

    const activeUsers = await this.userRepository.find({ where: { status: UserStatus.ACTIVE } });
    const siteUserIds = new Set<string>();
    if (this.userSiteRepository) {
      const rows = await this.userSiteRepository.find({ where: { siteCode } });
      rows.forEach((r) => siteUserIds.add(r.userId));
    }

    const rosterUsers = activeUsers.filter(
      (u) =>
        u.userId.toUpperCase() !== caller.userId.toUpperCase() &&
        (u.siteCode === siteCode || siteUserIds.has(u.userId)),
    );

    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const targetIds = rosterUsers.map((u) => u.userId);

    const [photos, days] =
      targetIds.length > 0
        ? await Promise.all([
            this.photoRepository.find({ where: { userId: In(targetIds), isActive: true } }),
            this.dayRepository.find({ where: { userId: In(targetIds), date: todayIst } }),
          ])
        : [[], []];

    const photoMap = new Map<string, UserPhotoEntity>();
    for (const p of photos) {
      const prev = photoMap.get(p.userId);
      if (!prev || p.version > prev.version) photoMap.set(p.userId, p);
    }
    const dayMap = new Map(days.map((d) => [d.userId, d]));

    return {
      site_code: siteCode,
      date_local: todayIst,
      employees: rosterUsers.map((u) => {
        const photo = photoMap.get(u.userId);
        const day = dayMap.get(u.userId);
        return {
          user_id: u.userId,
          display_name: u.name,
          has_photo: Boolean(photo),
          photo_hash: photo?.hash ?? null,
          photo_version: photo?.version ?? null,
          in_time: day?.inTime ? day.inTime.toISOString() : null,
          out_time: day?.outTime ? day.outTime.toISOString() : null,
        };
      }),
    };
  }

  private async resolveAuthorizedTargetEmployee(
    caller: AuthenticatedUser,
    targetUserId: string,
  ): Promise<{ user: UserEntity; activePhoto: UserPhotoEntity | null }> {
    const user = await this.userRepository.findOne({ where: { userId: targetUserId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Active employee not found.' });
    }

    const accessible = await this.getAccessibleSiteCodesForCaller(caller);
    if (accessible) {
      const targetSites = await this.getUserAssignedSiteCodes(user);
      const hasSharedSite = Array.from(targetSites).some((s) => accessible.has(s));
      if (!hasSharedSite) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SITE',
          message: 'You do not have access to this employee’s site.',
        });
      }
    }

    const activePhoto = await this.photoRepository
      .createQueryBuilder('photo')
      .addSelect('photo.imageData')
      .where('photo.userId = :userId AND photo.isActive = :isActive', {
        userId: user.userId,
        isActive: true,
      })
      .orderBy('photo.version', 'DESC')
      .getOne();

    return { user, activePhoto };
  }

  async getProxyEmployeePhotoMeta(
    caller: AuthenticatedUser,
    targetUserId: string,
  ): Promise<ProxyEmployeePhotoMetaDto> {
    this.enforcePhotoRateLimit(caller.userId);
    const { user, activePhoto } = await this.resolveAuthorizedTargetEmployee(caller, targetUserId);
    if (this.accessLogRepository) {
      await this.accessLogRepository.save(
        this.accessLogRepository.create({
          adminUserId: caller.userId,
          kind: EvidenceAccessKind.PROXY_PHOTO,
          targetId: user.userId,
        }),
      );
    }
    return {
      user_id: user.userId,
      has_photo: Boolean(activePhoto),
      photo_version: activePhoto?.version ?? null,
      photo_hash: activePhoto?.hash ?? null,
    };
  }

  async getProxyEmployeePhotoFile(
    caller: AuthenticatedUser,
    targetUserId: string,
  ): Promise<{ data: Buffer; mimeType: string; hash: string }> {
    this.enforcePhotoRateLimit(caller.userId);
    const { user, activePhoto } = await this.resolveAuthorizedTargetEmployee(caller, targetUserId);
    if (!activePhoto || !activePhoto.imageData || activePhoto.imageData.length === 0) {
      throw new NotFoundException({
        code: 'PHOTO_NOT_FOUND',
        message: 'Employee has no registered active photo.',
      });
    }

    if (this.accessLogRepository) {
      await this.accessLogRepository.save(
        this.accessLogRepository.create({
          adminUserId: caller.userId,
          kind: EvidenceAccessKind.PROXY_PHOTO,
          targetId: user.userId,
        }),
      );
    }

    return {
      data: activePhoto.imageData,
      mimeType: activePhoto.mimeType || 'image/jpeg',
      hash: activePhoto.hash,
    };
  }

  async syncProxyPunches(
    caller: AuthenticatedUser,
    items: ProxySyncPunchItemDto[],
  ): Promise<SyncBatchResponseDto> {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_PAYLOAD',
        message: 'items must be a non-empty array.',
      });
    }

    const accessible = await this.getAccessibleSiteCodesForCaller(caller);
    const toleranceM = Number(process.env.PROXY_GEOFENCE_TOLERANCE_M ?? 25) || 0;

    const batchId = uuidv4();
    const batchEntity = this.syncBatchRepository.create({
      batchId,
      userId: caller.userId,
      recordsCount: items.length,
      status: SyncBatchStatus.SUCCESS,
    });
    await this.syncBatchRepository.save(batchEntity);

    const results: PunchSyncResultDto[] = [];
    const affectedUserDates = new Set<string>();

    for (const item of items) {
      if (!item.punch_uuid || !item.target_user_id || !item.site_code || !item.date_local || !item.type || !item.punch_time_utc) {
        results.push({
          punch_uuid: item.punch_uuid || 'unknown',
          status: PunchSyncStatus.REJECTED,
          reason: 'Missing required proxy punch fields.',
        });
        continue;
      }

      if (item.target_user_id.trim().toUpperCase() === caller.userId.trim().toUpperCase()) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: 'Supervisors cannot mark their own attendance through proxy flow.',
        });
        continue;
      }

      if (accessible && !accessible.has(item.site_code)) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SITE',
          message: `You do not have access to site ${item.site_code}.`,
        });
      }

      const targetUser = await this.userRepository.findOne({ where: { userId: item.target_user_id } });
      if (!targetUser || targetUser.status !== UserStatus.ACTIVE) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: 'Target employee is not active.',
        });
        continue;
      }

      const targetSites = await this.getUserAssignedSiteCodes(targetUser);
      if (accessible && !Array.from(targetSites).some((s) => accessible.has(s))) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SITE',
          message: 'Target employee belongs to a site outside your access.',
        });
      }
      if (!targetSites.has(item.site_code)) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: `Employee ${item.target_user_id} is not assigned to site ${item.site_code}.`,
        });
        continue;
      }

      const site = await this.officeConfigRepository.findOne({ where: { officeId: item.site_code } });
      if (!site || site.isActive === false) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: `Site ${item.site_code} is not active.`,
        });
        continue;
      }

      const markerDist = this.calculateDistanceMeters(
        item.marker_latitude,
        item.marker_longitude,
        Number(site.latitude),
        Number(site.longitude),
      );
      if (markerDist > Number(site.radiusM || 100) + toleranceM) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: 'Supervisor is outside the selected site geofence.',
        });
        continue;
      }

      if (!item.ref_user_id || item.ref_user_id.trim().toUpperCase() !== targetUser.userId.trim().toUpperCase()) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: 'Reference face profile does not match the target employee.',
        });
        continue;
      }

      const activePhoto = await this.photoRepository
        .createQueryBuilder('photo')
        .where('photo.userId = :userId AND photo.isActive = :isActive', {
          userId: targetUser.userId,
          isActive: true,
        })
        .orderBy('photo.version', 'DESC')
        .getOne();

      if (!activePhoto) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: 'Target employee has no registered profile photo.',
        });
        continue;
      }

      // Idempotent by punch_uuid
      const existingByUuid = await this.punchRepository.findOne({
        where: { punchUuid: item.punch_uuid },
      });
      if (existingByUuid) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.DUPLICATE,
          reason: 'Punch record already synced',
        });
        continue;
      }

      // One IN and one OUT per target employee per date_local
      const existingSameType = await this.punchRepository.findOne({
        where: {
          userId: targetUser.userId,
          dateLocal: item.date_local,
          type: item.type as PunchType,
        },
      });
      if (existingSameType) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          reason: `Target employee already has a ${item.type} punch for ${item.date_local}.`,
        });
        continue;
      }

      const threshold = site.matchThreshold ? Number(site.matchThreshold) : 0.46;
      const rawBest = this.extractRawBestScore(item);
      const flags: string[] = ['PROXY_PUNCH'];
      if (rawBest !== null && rawBest < threshold + 0.05) {
        flags.push('FLAG_MARGINAL');
      }
      if (item.ref_photo_hash && activePhoto.hash && item.ref_photo_hash !== activePhoto.hash) {
        flags.push('FLAG_REF_MISMATCH');
      }
      if (isOldAppVersion(item.app_version)) {
        flags.push('FLAG_OLD_APP');
      }

      const resolvedShiftType = this.resolveShiftType(
        (item.shift_type || (item as any).shiftType || '').toString(),
        item.punch_time_utc,
      );

      const punchEntity = this.punchRepository.create({
        punchUuid: item.punch_uuid,
        userId: targetUser.userId,
        dateLocal: item.date_local,
        type: item.type as PunchType,
        locationType: LocationType.OFFICE,
        shiftType: resolvedShiftType,
        punchTimeUtc: new Date(item.punch_time_utc),
        timeSource: (item.time_source as TimeSource) || TimeSource.NTP,
        timeUnverified: Boolean(item.time_unverified),
        latitude: item.latitude,
        longitude: item.longitude,
        distanceM: item.distance_m ?? Math.round(markerDist * 100) / 100,
        matchScore: item.match_score,
        matchScoreRaw: rawBest,
        imagePath: null,
        syncBatchId: batchId,
        frameScores: item.frame_scores || null,
        appVersion: item.app_version || null,
        refUserId: item.ref_user_id || null,
        refPhotoHash: item.ref_photo_hash || null,
        refPhotoVersion: item.ref_photo_version != null ? Number(item.ref_photo_version) : null,
        reviewFlags: flags.join(','),
        siteCode: item.site_code,
        method: PunchMethod.SUPERVISOR,
        markedByUserId: caller.userId,
        markerLatitude: item.marker_latitude,
        markerLongitude: item.marker_longitude,
        markerDistanceM: item.marker_distance_m ?? Math.round(markerDist * 100) / 100,
      });

      await this.punchRepository.save(punchEntity);
      affectedUserDates.add(`${targetUser.userId}|${item.date_local}`);

      results.push({
        punch_uuid: item.punch_uuid,
        status: PunchSyncStatus.ACCEPTED,
        reason: null,
      });
    }

    for (const key of affectedUserDates) {
      const [uId, dLocal] = key.split('|');
      await this.recalculateDaySummary(uId, dLocal);
    }

    const hasRejected = results.some((r) => r.status === PunchSyncStatus.REJECTED);
    const hasAccepted = results.some((r) => r.status === PunchSyncStatus.ACCEPTED);
    if (hasRejected && hasAccepted) {
      batchEntity.status = SyncBatchStatus.PARTIAL;
      await this.syncBatchRepository.save(batchEntity);
    } else if (hasRejected && !hasAccepted) {
      batchEntity.status = SyncBatchStatus.FAILED;
      await this.syncBatchRepository.save(batchEntity);
    }

    return {
      batch_id: batchId,
      processed_count: items.length,
      results,
    };
  }

  async getMonthlyAttendance(
    userId: string,
    month: string,
  ): Promise<MonthlyAttendanceResponseDto> {
    const monthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;
    if (!month || !monthRegex.test(month)) {
      throw new BadRequestException({
        code: 'INVALID_MONTH_FORMAT',
        message: 'Target month must match format YYYY-MM (e.g. 2026-09).',
      });
    }

    const dayEntities = await this.dayRepository.find({
      where: { userId, date: Like(`${month}-%`) },
      order: { date: 'ASC' },
    });

    const punchEntities = await this.punchRepository.find({
      where: { userId, dateLocal: Like(`${month}-%`) },
      order: { punchTimeUtc: 'ASC' },
    });

    const days: DaySummaryDto[] = dayEntities.map((d) => ({
      date_local: d.date,
      in_time: d.inTime ? (d.inTime instanceof Date ? d.inTime.toISOString() : new Date(d.inTime).toISOString()) : null,
      out_time: d.outTime ? (d.outTime instanceof Date ? d.outTime.toISOString() : new Date(d.outTime).toISOString()) : null,
      status: d.status,
      time_unverified: d.timeUnverified,
    }));

    const punches: SyncPunchItemDto[] = punchEntities.map((p) => ({
      punch_uuid: p.punchUuid,
      user_id: p.userId,
      date_local: p.dateLocal,
      type: p.type,
      location_type: p.locationType || LocationType.OFFICE,
      punch_time_utc: p.punchTimeUtc instanceof Date ? p.punchTimeUtc.toISOString() : new Date(p.punchTimeUtc).toISOString(),
      time_source: p.timeSource,
      time_unverified: p.timeUnverified,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      distance_m: Number(p.distanceM),
      match_score: Number(p.matchScore),
      image_file_name: p.imagePath ? path.basename(p.imagePath) : null,
    }));

    return {
      month,
      days,
      punches,
    };
  }
}
