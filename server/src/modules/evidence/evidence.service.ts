import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, IsNull, Not, Repository } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  AttendancePunchEntity,
  PunchMethod,
} from '../../database/entities/attendance-punch.entity';
import { PunchEvidenceEntity } from '../../database/entities/punch-evidence.entity';
import { TrackingStopEntity } from '../../database/entities/tracking-stop.entity';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
import {
  EvidenceAccessKind,
  EvidenceAccessLogEntity,
} from '../../database/entities/evidence-access-log.entity';
import { StorageService } from '../storage/storage.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  ConfirmEvidenceFrameDto,
  EvidenceUploadFrameRequestDto,
  UpdateEvidenceSettingsDto,
} from './dto/evidence.dto';

export const MAX_EVIDENCE_FRAME_BYTES = 300 * 1024; // 300 KB
export const MAX_STOP_PHOTO_BYTES = 1536 * 1024; // 1.5 MB
export const DEFAULT_EVIDENCE_RETENTION_DAYS = 30;
export const DEFAULT_STOP_PHOTO_RETENTION_DAYS = 90;

@Injectable()
export class EvidenceService {
  private readonly logger = new Logger(EvidenceService.name);

  constructor(
    @InjectRepository(AttendancePunchEntity)
    private readonly punchRepo: Repository<AttendancePunchEntity>,
    @InjectRepository(PunchEvidenceEntity)
    private readonly evidenceRepo: Repository<PunchEvidenceEntity>,
    @InjectRepository(TrackingStopEntity)
    private readonly stopRepo: Repository<TrackingStopEntity>,
    @InjectRepository(AppSettingEntity)
    private readonly settingsRepo: Repository<AppSettingEntity>,
    @InjectRepository(EvidenceAccessLogEntity)
    private readonly accessLogRepo: Repository<EvidenceAccessLogEntity>,
    private readonly storageService: StorageService,
    private readonly permissionsService: PermissionsService,
  ) {}

  private normalizeImageContentType(raw?: string): string {
    const ct = (raw || 'image/jpeg').trim().toLowerCase();
    if (ct === 'image/jpg' || ct === 'image/jpeg') {
      return 'image/jpeg';
    }
    throw new BadRequestException({
      code: 'INVALID_CONTENT_TYPE',
      message: 'Only image/jpeg is allowed.',
    });
  }

  private buildPunchEvidenceKey(punch: AttendancePunchEntity, frameIndex: number): string {
    const d = punch.punchTimeUtc ? new Date(punch.punchTimeUtc) : new Date();
    const yyyy = String(d.getUTCFullYear());
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `punch-evidence/${yyyy}/${mm}/${punch.punchUuid}/frame-${frameIndex}.jpg`;
  }

  private buildStopPhotoKey(stop: TrackingStopEntity): string {
    const d = stop.arrivedAtUtc ? new Date(stop.arrivedAtUtc) : new Date();
    const yyyy = String(d.getUTCFullYear());
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `stop-photos/${yyyy}/${mm}/${stop.sessionId}/${stop.id}.jpg`;
  }

  private async isProxyEvidenceRequired(): Promise<boolean> {
    const setting = await this.settingsRepo.findOne({
      where: { settingKey: 'proxy_evidence_required' },
    });
    if (!setting) return true;
    return setting.settingValue.trim().toLowerCase() !== 'false';
  }

  private async assertPunchEvidenceAuthorized(
    userId: string,
    role: string,
    punchId: string,
  ): Promise<AttendancePunchEntity> {
    const punch = await this.punchRepo.findOne({ where: { punchUuid: punchId } });
    if (!punch) {
      throw new NotFoundException({
        code: 'PUNCH_NOT_FOUND',
        message: `Punch ${punchId} not found.`,
      });
    }

    const isSelfOwner = punch.userId === userId;
    const isProxyMarker =
      punch.method === PunchMethod.SUPERVISOR && punch.markedByUserId === userId;

    if (!isSelfOwner && !isProxyMarker) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only upload evidence for your own or proxy-marked punches.',
      });
    }

    if (isProxyMarker && (await this.isProxyEvidenceRequired())) {
      return punch;
    }

    const access = await this.permissionsService.resolveRoleAccess(role);
    if (!access.captureEvidence) {
      throw new ForbiddenException({
        code: 'EVIDENCE_CAPTURE_DISABLED',
        message: 'Evidence capture is not enabled for your role.',
      });
    }

    return punch;
  }

  async requestPunchEvidenceUploadUrls(
    userId: string,
    role: string,
    punchId: string,
    frames: EvidenceUploadFrameRequestDto[],
  ) {
    const punch = await this.assertPunchEvidenceAuthorized(userId, role, punchId);

    const seen = new Set<number>();
    const items = [];
    for (const f of frames) {
      if (seen.has(f.frame_index)) {
        throw new BadRequestException({
          code: 'DUPLICATE_FRAME_INDEX',
          message: `Duplicate frame_index ${f.frame_index}.`,
        });
      }
      seen.add(f.frame_index);

      if (f.size_bytes <= 0 || f.size_bytes > MAX_EVIDENCE_FRAME_BYTES) {
        throw new BadRequestException({
          code: 'FILE_TOO_LARGE',
          message: `Evidence frame exceeds ${MAX_EVIDENCE_FRAME_BYTES} bytes.`,
        });
      }

      const contentType = this.normalizeImageContentType(f.content_type);
      const key = this.buildPunchEvidenceKey(punch, f.frame_index);
      const uploadUrl = await this.storageService.getPresignedPutUrl(
        key,
        contentType,
        f.size_bytes,
        600,
      );

      items.push({
        frame_index: f.frame_index,
        key,
        upload_url: uploadUrl,
        expires_in_seconds: 600,
      });
    }

    return { punch_id: punchId, items };
  }

  async confirmPunchEvidence(
    userId: string,
    role: string,
    punchId: string,
    frames: ConfirmEvidenceFrameDto[],
  ) {
    const punch = await this.assertPunchEvidenceAuthorized(userId, role, punchId);

    const saved = [];
    for (const f of frames) {
      const expectedKey = this.buildPunchEvidenceKey(punch, f.frame_index);
      if (f.key !== expectedKey) {
        throw new BadRequestException({
          code: 'INVALID_STORAGE_KEY',
          message: `Unexpected storage key for frame ${f.frame_index}.`,
        });
      }

      const head = await this.storageService.headObject(f.key);
      if (!head.exists) {
        throw new BadRequestException({
          code: 'OBJECT_NOT_FOUND',
          message: `Uploaded object not found for frame ${f.frame_index}.`,
        });
      }

      const sizeBytes = head.sizeBytes ?? 0;
      const contentType = (head.contentType || 'image/jpeg').toLowerCase();
      if (
        sizeBytes <= 0 ||
        sizeBytes > MAX_EVIDENCE_FRAME_BYTES ||
        (contentType !== 'image/jpeg' && contentType !== 'image/jpg')
      ) {
        await this.storageService.deleteAllVersions(f.key);
        throw new BadRequestException({
          code: 'INVALID_UPLOADED_OBJECT',
          message: `Frame ${f.frame_index} violated size or content type limits and was deleted.`,
        });
      }

      let row = await this.evidenceRepo.findOne({
        where: { punchId, frameIndex: f.frame_index },
      });
      if (!row) {
        row = this.evidenceRepo.create({
          punchId,
          userId: punch.userId,
          frameIndex: f.frame_index,
          s3Key: f.key,
          contentType: 'image/jpeg',
          sizeBytes,
          frameScore: f.frame_score ?? null,
        });
      } else {
        row.s3Key = f.key;
        row.contentType = 'image/jpeg';
        row.sizeBytes = sizeBytes;
        row.frameScore = f.frame_score ?? null;
      }
      saved.push(await this.evidenceRepo.save(row));
    }

    return {
      punch_id: punchId,
      saved_count: saved.length,
    };
  }

  async requestStopPhotoUploadUrl(
    userId: string,
    stopId: string,
    sizeBytes: number,
    contentType?: string,
  ) {
    const stop = await this.stopRepo.findOne({
      where: { id: stopId },
      relations: ['session'],
    });
    if (!stop) {
      throw new NotFoundException({
        code: 'STOP_NOT_FOUND',
        message: `Tracking stop ${stopId} not found.`,
      });
    }
    if (!stop.session || stop.session.userId !== userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only upload photos for your own tracking stops.',
      });
    }

    if (sizeBytes <= 0 || sizeBytes > MAX_STOP_PHOTO_BYTES) {
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: `Stop photo exceeds ${MAX_STOP_PHOTO_BYTES} bytes.`,
      });
    }

    const normalizedCt = this.normalizeImageContentType(contentType);
    const key = this.buildStopPhotoKey(stop);
    const uploadUrl = await this.storageService.getPresignedPutUrl(
      key,
      normalizedCt,
      sizeBytes,
      600,
    );

    return {
      stop_id: stopId,
      key,
      upload_url: uploadUrl,
      expires_in_seconds: 600,
    };
  }

  async confirmStopPhoto(userId: string, stopId: string, key: string) {
    const stop = await this.stopRepo.findOne({
      where: { id: stopId },
      relations: ['session'],
    });
    if (!stop) {
      throw new NotFoundException({
        code: 'STOP_NOT_FOUND',
        message: `Tracking stop ${stopId} not found.`,
      });
    }
    if (!stop.session || stop.session.userId !== userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only confirm photos for your own tracking stops.',
      });
    }

    const expectedKey = this.buildStopPhotoKey(stop);
    if (key !== expectedKey) {
      throw new BadRequestException({
        code: 'INVALID_STORAGE_KEY',
        message: 'Unexpected storage key for tracking stop photo.',
      });
    }

    const head = await this.storageService.headObject(key);
    if (!head.exists) {
      throw new BadRequestException({
        code: 'OBJECT_NOT_FOUND',
        message: 'Uploaded stop photo object was not found in storage.',
      });
    }

    const sizeBytes = head.sizeBytes ?? 0;
    const contentType = (head.contentType || 'image/jpeg').toLowerCase();
    if (
      sizeBytes <= 0 ||
      sizeBytes > MAX_STOP_PHOTO_BYTES ||
      (contentType !== 'image/jpeg' && contentType !== 'image/jpg')
    ) {
      await this.storageService.deleteAllVersions(key);
      throw new BadRequestException({
        code: 'INVALID_UPLOADED_OBJECT',
        message: 'Stop photo violated size or content type limits and was deleted.',
      });
    }

    stop.photoKey = key;
    stop.photoSize = sizeBytes;
    stop.photoUploadedAt = new Date();
    await this.stopRepo.save(stop);

    return {
      stop_id: stopId,
      photo_size: sizeBytes,
      photo_uploaded_at: stop.photoUploadedAt.toISOString(),
    };
  }

  async getPunchEvidenceForAdmin(adminUserId: string, punchId: string) {
    const punch = await this.punchRepo.findOne({ where: { punchUuid: punchId } });
    if (!punch) {
      throw new NotFoundException({
        code: 'PUNCH_NOT_FOUND',
        message: `Punch ${punchId} not found.`,
      });
    }

    const rows = await this.evidenceRepo.find({
      where: { punchId },
      order: { frameIndex: 'ASC' },
    });

    if (rows.length === 0) {
      const settings = await this.getRetentionSettings();
      const cutoff = new Date(
        Date.now() - settings.evidence_retention_days * 24 * 60 * 60 * 1000,
      );
      const punchTime = punch.punchTimeUtc ? new Date(punch.punchTimeUtc) : new Date();
      return {
        punch_id: punchId,
        status: punchTime < cutoff ? 'EXPIRED' : 'NOT_CAPTURED',
        expires_in_seconds: 0,
        frames: [],
      };
    }

    const frames = await Promise.all(
      rows.map(async (row) => ({
        frame_index: row.frameIndex,
        frame_score: row.frameScore,
        size_bytes: row.sizeBytes,
        url: await this.storageService.getPresignedGetUrl(row.s3Key, 300),
      })),
    );

    await this.accessLogRepo.save(
      this.accessLogRepo.create({
        adminUserId,
        kind: EvidenceAccessKind.PUNCH_EVIDENCE,
        targetId: punchId,
      }),
    );

    return {
      punch_id: punchId,
      status: 'AVAILABLE',
      expires_in_seconds: 300,
      frames,
    };
  }

  async logStopPhotoAccess(adminUserId: string, stopId: string) {
    await this.accessLogRepo.save(
      this.accessLogRepo.create({
        adminUserId,
        kind: EvidenceAccessKind.STOP_PHOTO,
        targetId: stopId,
      }),
    );
  }

  async getRetentionSettings(): Promise<{
    evidence_retention_days: number;
    stop_photo_retention_days: number;
  }> {
    const rows = await this.settingsRepo.find();
    const map = new Map(rows.map((r) => [r.settingKey, r.settingValue]));
    const evDays = parseInt(map.get('evidence_retention_days') || '', 10);
    const stopDays = parseInt(map.get('stop_photo_retention_days') || '', 10);

    return {
      evidence_retention_days:
        Number.isFinite(evDays) && evDays > 0 ? evDays : DEFAULT_EVIDENCE_RETENTION_DAYS,
      stop_photo_retention_days:
        Number.isFinite(stopDays) && stopDays > 0 ? stopDays : DEFAULT_STOP_PHOTO_RETENTION_DAYS,
    };
  }

  async updateRetentionSettings(dto: UpdateEvidenceSettingsDto) {
    if (dto.evidence_retention_days !== undefined) {
      await this.settingsRepo.save(
        this.settingsRepo.create({
          settingKey: 'evidence_retention_days',
          settingValue: String(dto.evidence_retention_days),
        }),
      );
    }
    if (dto.stop_photo_retention_days !== undefined) {
      await this.settingsRepo.save(
        this.settingsRepo.create({
          settingKey: 'stop_photo_retention_days',
          settingValue: String(dto.stop_photo_retention_days),
        }),
      );
    }
    return this.getRetentionSettings();
  }

  async purgeEvidence(mode: 'expired' | 'all' = 'expired') {
    const settings = await this.getRetentionSettings();
    const now = Date.now();
    const evidenceCutoff = new Date(
      now - settings.evidence_retention_days * 24 * 60 * 60 * 1000,
    );
    const stopCutoff = new Date(
      now - settings.stop_photo_retention_days * 24 * 60 * 60 * 1000,
    );

    const evidenceRows =
      mode === 'all'
        ? await this.evidenceRepo.find()
        : await this.evidenceRepo.find({
            where: { createdAt: LessThan(evidenceCutoff) },
          });

    let deletedEvidence = 0;
    for (const row of evidenceRows) {
      await this.storageService.deleteAllVersions(row.s3Key);
      await this.evidenceRepo.delete({ id: row.id });
      deletedEvidence += 1;
    }

    const stopRows =
      mode === 'all'
        ? await this.stopRepo.find({ where: { photoKey: Not(IsNull()) } })
        : await this.stopRepo.find({
            where: {
              photoKey: Not(IsNull()),
              photoUploadedAt: LessThan(stopCutoff),
            },
          });

    let deletedStopPhotos = 0;
    for (const stop of stopRows) {
      if (stop.photoKey) {
        await this.storageService.deleteAllVersions(stop.photoKey);
      }
      stop.photoKey = null;
      stop.photoSize = null;
      stop.photoUploadedAt = null;
      await this.stopRepo.save(stop);
      deletedStopPhotos += 1;
    }

    return {
      mode,
      deleted_evidence_frames: deletedEvidence,
      deleted_stop_photos: deletedStopPhotos,
    };
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async runScheduledRetentionPurge() {
    try {
      const result = await this.purgeEvidence('expired');
      this.logger.log(
        `Scheduled retention purge complete: evidence=${result.deleted_evidence_frames}, stopPhotos=${result.deleted_stop_photos}`,
      );
    } catch (err: any) {
      this.logger.error(`Scheduled retention purge failed: ${err?.message || err}`);
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async flagMissingProxyEvidence(now: Date = new Date()): Promise<{ flagged: number }> {
    try {
      const settingsRows = await this.settingsRepo.find();
      const map = new Map(settingsRows.map((r) => [r.settingKey, r.settingValue]));
      const proxyReq = (map.get('proxy_evidence_required') ?? 'true').trim().toLowerCase() !== 'false';
      if (!proxyReq) {
        return { flagged: 0 };
      }

      const graceParsed = parseInt(map.get('proxy_evidence_grace_hours') || '', 10);
      const graceHours = Number.isFinite(graceParsed) && graceParsed >= 1 ? graceParsed : 24;
      const cutoff = new Date(now.getTime() - graceHours * 60 * 60 * 1000);

      const candidates = await this.punchRepo
        .createQueryBuilder('p')
        .leftJoin(PunchEvidenceEntity, 'pe', 'pe.punchId = p.punchUuid')
        .where('p.method = :method', { method: PunchMethod.SUPERVISOR })
        .andWhere('p.punchTimeUtc < :cutoff', { cutoff })
        .andWhere('p.deletedAt IS NULL')
        .andWhere('pe.id IS NULL')
        .getMany();

      let flagged = 0;
      for (const punch of candidates) {
        const existingFlags = (punch.reviewFlags || '')
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean);
        if (existingFlags.includes('FLAG_PROXY_NO_EVIDENCE')) {
          continue;
        }
        existingFlags.push('FLAG_PROXY_NO_EVIDENCE');
        punch.reviewFlags = existingFlags.join(',');
        await this.punchRepo.save(punch);
        flagged += 1;
      }

      if (flagged > 0) {
        this.logger.log(`Flagged ${flagged} supervisor punch(es) with FLAG_PROXY_NO_EVIDENCE.`);
      }
      return { flagged };
    } catch (err: any) {
      this.logger.error(`Missing proxy evidence check failed: ${err?.message || err}`);
      return { flagged: 0 };
    }
  }
}
