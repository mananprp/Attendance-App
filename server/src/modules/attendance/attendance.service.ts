import {
  Injectable,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import * as fs from 'fs';
import * as path from 'path';
import {
  AttendancePunchEntity,
  PunchType,
  TimeSource,
  LocationType,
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
import { UserEntity } from '../../database/entities/user.entity';
import { SyncPunchItemDto } from './dto/sync-punch-item.dto';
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
  ) {}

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
      const rawShiftType = (item.shift_type || (item as any).shiftType || '').toString().trim().toUpperCase();
      let resolvedShiftType = ['GENERAL', 'EVENING', 'NIGHT'].includes(rawShiftType) ? rawShiftType : '';
      if (!resolvedShiftType || resolvedShiftType === 'GENERAL') {
        const punchDate = new Date(item.punch_time_utc);
        const istHour = parseInt(
          new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: 'numeric',
            hour12: false,
          }).format(punchDate),
          10
        );
        if (istHour >= 13 && istHour <= 18) {
          resolvedShiftType = 'EVENING';
        } else if (istHour >= 19 || istHour < 6) {
          resolvedShiftType = 'NIGHT';
        } else {
          resolvedShiftType = 'GENERAL';
        }
      }

      // Persist punch
      if (item.ref_user_id && item.ref_user_id.toUpperCase() !== userId.toUpperCase()) {
        this.logger.warn(
          `REFERENCE_MISMATCH: Punch ${item.punch_uuid} for user ${userId} used reference owner ${item.ref_user_id}`,
        );
      }

      // Determine rawBest: prefer item.match_score_raw, then max of parsed frame_scores
      let rawBest: number | null = null;
      if (typeof item.match_score_raw === 'number' && !isNaN(item.match_score_raw)) {
        rawBest = item.match_score_raw;
      } else if (item.frame_scores && typeof item.frame_scores === 'string') {
        const parsedScores = item.frame_scores
          .split(',')
          .map((s) => parseFloat(s.trim()))
          .filter((n) => !isNaN(n));
        if (parsedScores.length > 0) {
          rawBest = Math.max(...parsedScores);
        }
      }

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
      });
    } else {
      dayRecord.inTime = firstIn;
      dayRecord.outTime = lastOut;
      dayRecord.status = status;
      dayRecord.timeUnverified = timeUnverified;
      dayRecord.shiftType = shiftType;
    }

    await this.dayRepository.save(dayRecord);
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
