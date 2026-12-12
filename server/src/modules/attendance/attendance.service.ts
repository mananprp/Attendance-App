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
import { Repository, Like, In, DataSource, IsNull, Not, LessThanOrEqual } from 'typeorm';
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
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { PunchRejectionEntity } from '../../database/entities/punch-rejection.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import {
  addDaysYmd,
  formatDateKolkata,
  getShiftBoundsUtcMs,
  matchShiftForPunchIn,
} from './shift-time.util';
import {
  EvidenceAccessKind,
  EvidenceAccessLogEntity,
} from '../../database/entities/evidence-access-log.entity';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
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

export function isOldAppVersion(
  version?: string | null,
  minVersion = '1.0.1',
): boolean {
  if (!version || typeof version !== 'string' || !version.trim()) return true;
  const parts = version.trim().split('.').map((p) => parseInt(p, 10) || 0);
  const minParts = minVersion.trim().split('.').map((p) => parseInt(p, 10) || 0);
  const len = Math.max(parts.length, minParts.length);
  for (let i = 0; i < len; i++) {
    const v = parts[i] || 0;
    const m = minParts[i] || 0;
    if (v < m) return true;
    if (v > m) return false;
  }
  return false;
}

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);
  private readonly photoAccessCounts = new Map<string, { count: number; resetAt: number }>();
  private static readonly shiftLocks = new Map<string, Promise<void>>();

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
    @Optional()
    @InjectRepository(AppSettingEntity)
    private readonly appSettingRepository?: Repository<AppSettingEntity>,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    @InjectRepository(SiteSupervisorEntity)
    private readonly siteSupervisorRepository?: Repository<SiteSupervisorEntity>,
    @Optional()
    @InjectRepository(SiteShiftEntity)
    private readonly siteShiftRepository?: Repository<SiteShiftEntity>,
    @Optional()
    @InjectRepository(ShiftManpowerEntity)
    private readonly shiftManpowerRepository?: Repository<ShiftManpowerEntity>,
    @Optional()
    @InjectRepository(PunchRejectionEntity)
    private readonly punchRejectionRepository?: Repository<PunchRejectionEntity>,
    @Optional()
    @InjectRepository(RoleEntity)
    private readonly roleRepository?: Repository<RoleEntity>,
  ) {}

  private parseFrameScores(raw?: string | null): number[] {
    if (!raw || typeof raw !== 'string') return [];
    return raw
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
  }

  private async getPunchPolicySettings(): Promise<{
    minAppVersionForPunch: string;
    minAppVersionEffectiveFrom: string;
    enforceScorePolicySelf: boolean;
    minFrameFloorRatio: number;
  }> {
    const minFrameFloorRatio = Number(process.env.MIN_FRAME_FLOOR_RATIO) || 0.75;
    if (!this.appSettingRepository) {
      return {
        minAppVersionForPunch: '',
        minAppVersionEffectiveFrom: '',
        enforceScorePolicySelf: false,
        minFrameFloorRatio,
      };
    }
    const rows = await this.appSettingRepository.find({
      where: {
        settingKey: In([
          'min_app_version_for_punch',
          'min_app_version_effective_from',
          'enforce_score_policy_self',
        ]),
      },
    });
    const map = new Map(rows.map((r) => [r.settingKey, r.settingValue]));
    return {
      minAppVersionForPunch: (map.get('min_app_version_for_punch') || '').trim(),
      minAppVersionEffectiveFrom: (map.get('min_app_version_effective_from') || '').trim(),
      enforceScorePolicySelf:
        (map.get('enforce_score_policy_self') || '').trim().toLowerCase() === 'true',
      minFrameFloorRatio,
    };
  }

  private isAppVersionBlocked(
    appVersion: string | null | undefined,
    punchTimeUtc: string,
    policy: { minAppVersionForPunch: string; minAppVersionEffectiveFrom: string },
  ): boolean {
    if (!policy.minAppVersionForPunch) return false;
    if (policy.minAppVersionEffectiveFrom) {
      const effectiveMs = new Date(policy.minAppVersionEffectiveFrom).getTime();
      const punchMs = new Date(punchTimeUtc).getTime();
      if (Number.isFinite(effectiveMs) && Number.isFinite(punchMs) && punchMs < effectiveMs) {
        return false;
      }
    }
    return isOldAppVersion(appVersion, policy.minAppVersionForPunch);
  }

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

  private async withShiftLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
    const prev = AttendanceService.shiftLocks.get(lockKey) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    const chain = prev.then(() => next);
    AttendanceService.shiftLocks.set(lockKey, chain);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (AttendanceService.shiftLocks.get(lockKey) === chain) {
        AttendanceService.shiftLocks.delete(lockKey);
      }
    }
  }

  private async logPunchRejection(params: {
    punchUuid: string;
    userId: string;
    siteCode: string | null;
    shiftId: number | null;
    shiftName: string | null;
    shiftDate: string | null;
    type: string;
    method: string;
    markedByUserId?: string | null;
    code: string;
    reason: string;
    punchTimeUtc: Date;
  }): Promise<void> {
    if (!this.punchRejectionRepository) return;
    try {
      await this.punchRejectionRepository.save(
        this.punchRejectionRepository.create({
          punchUuid: params.punchUuid,
          userId: params.userId,
          siteCode: params.siteCode,
          shiftId: params.shiftId,
          shiftName: params.shiftName,
          shiftDate: params.shiftDate,
          type: params.type,
          method: params.method,
          markedByUserId: params.markedByUserId ?? null,
          rejectionCode: params.code,
          rejectionReason: params.reason,
          punchTimeUtc: params.punchTimeUtc,
        }),
      );
    } catch (err) {
      this.logger.warn(`Failed to log punch rejection: ${(err as Error).message}`);
    }
  }

  private async userCountsTowardsManpower(userRole?: string): Promise<boolean> {
    if (this.permissionsService?.resolveRoleAccess) {
      const access = await this.permissionsService.resolveRoleAccess(userRole);
      if (typeof access.countsTowardsManpower === 'boolean') {
        return access.countsTowardsManpower;
      }
    }
    const normalized = (userRole || 'EMPLOYEE').trim().toUpperCase();
    return !['SUPERVISOR', 'ADMIN', 'SUPER_ADMIN'].includes(normalized);
  }

  private async processAndSavePunchWithShiftLock(params: {
    punchEntity: AttendancePunchEntity;
    targetUserRole?: string;
    requestedShiftId?: number | null;
  }): Promise<{
    accepted: boolean;
    code?: string;
    reason?: string;
    shift_id?: number | null;
    shift_name?: string | null;
    shift_date?: string | null;
  }> {
    const { punchEntity, targetUserRole, requestedShiftId } = params;
    const siteCode = punchEntity.siteCode || 'DEFAULT_OFFICE';

    const activeShifts = this.siteShiftRepository
      ? await this.siteShiftRepository.find({
          where: { siteCode, isActive: true },
          order: { startTime: 'ASC', id: 'ASC' },
        })
      : [];

    // Business Rule 6: A site with no shifts has NO lock (legacy behavior)
    if (activeShifts.length === 0) {
      punchEntity.shiftId = null;
      punchEntity.shiftName = null;
      punchEntity.shiftDate = punchEntity.dateLocal;
      if (this.dataSource?.transaction) {
        await this.dataSource.transaction(async (manager) => {
          await manager.getRepository(AttendancePunchEntity).save(punchEntity);
        });
      } else {
        await this.punchRepository.save(punchEntity);
      }
      return {
        accepted: true,
        shift_id: null,
        shift_name: null,
        shift_date: punchEntity.dateLocal,
      };
    }

    const punchTime = punchEntity.punchTimeUtc;

    if (punchEntity.type === PunchType.IN) {
      const matched = matchShiftForPunchIn(activeShifts, punchTime, requestedShiftId);
      if (!matched) {
        const reason = 'Selected shift is not active for this site.';
        await this.logPunchRejection({
          punchUuid: punchEntity.punchUuid,
          userId: punchEntity.userId,
          siteCode,
          shiftId: requestedShiftId ?? null,
          shiftName: null,
          shiftDate: punchEntity.dateLocal,
          type: punchEntity.type,
          method: punchEntity.method,
          markedByUserId: punchEntity.markedByUserId,
          code: 'NO_ACTIVE_SHIFT',
          reason,
          punchTimeUtc: punchTime,
        });
        return { accepted: false, code: 'NO_ACTIVE_SHIFT', reason };
      }

      const lockKey = `${siteCode}|${matched.shift.id}|${matched.shiftDate}`;
      return this.withShiftLock(lockKey, async () => {
        const executeInManager = async (
          punchRepo: Repository<AttendancePunchEntity>,
          manpowerRepo?: Repository<ShiftManpowerEntity>,
          userRepo?: Repository<UserEntity>,
          roleRepo?: Repository<RoleEntity>,
          execSql?: (sql: string, params?: any[]) => Promise<any>,
        ) => {
          if (execSql && this.dataSource?.options?.type === 'mssql') {
            await execSql(
              `EXEC sp_getapplock @Resource = @0, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000`,
              [`shift_lock_${lockKey}`],
            );
          }

          // Check if removed/deleted from this shift today
          const removedPunch = await punchRepo.findOne({
            where: {
              userId: punchEntity.userId,
              shiftId: matched.shift.id,
              shiftDate: matched.shiftDate,
              type: PunchType.IN,
              deletedAt: Not(IsNull()),
            },
          });
          if (removedPunch) {
            const reason = `You were removed from shift ${matched.shift.name} on ${matched.shiftDate} and cannot rejoin.`;
            return { accepted: false, code: 'REMOVED_FROM_SHIFT', reason };
          }

          // Business Rule 4: One shift per guard per shift date
          const existingSameDate = await punchRepo.findOne({
            where: {
              userId: punchEntity.userId,
              shiftDate: matched.shiftDate,
              type: PunchType.IN,
              deletedAt: IsNull(),
            },
          });
          if (existingSameDate) {
            const reason = `Already punched in for ${matched.shiftDate} (${existingSameDate.shiftName || existingSameDate.shiftType}).`;
            return { accepted: false, code: 'ALREADY_PUNCHED', reason };
          }

          // Business Rules 2, 3, 6, 7, 8: Check manpower lock
          const countsToward = await this.userCountsTowardsManpower(targetUserRole);
          if (
            punchEntity.locationType === LocationType.OFFICE &&
            countsToward &&
            manpowerRepo
          ) {
            const effective = await manpowerRepo.findOne({
              where: {
                shiftId: matched.shift.id,
                effectiveFrom: LessThanOrEqual(matched.shiftDate),
              },
              order: { effectiveFrom: 'DESC', id: 'DESC' },
            });

            if (effective) {
              if (effective.requiredCount <= 0) {
                const reason = `Shift ${matched.shift.name} is blocked (required manpower is 0).`;
                return { accepted: false, code: 'SHIFT_FULL', reason };
              }

              const activeIns = await punchRepo.find({
                where: {
                  siteCode,
                  shiftId: matched.shift.id,
                  shiftDate: matched.shiftDate,
                  type: PunchType.IN,
                  locationType: LocationType.OFFICE,
                  deletedAt: IsNull(),
                },
              });

              let filled = 0;
              if (activeIns.length > 0) {
                const uniqueUsers = Array.from(new Set(activeIns.map((p) => p.userId)));
                if (userRepo && roleRepo) {
                  const [users, roles] = await Promise.all([
                    userRepo.find({ where: { userId: In(uniqueUsers) }, select: ['userId', 'role'] }),
                    roleRepo.find(),
                  ]);
                  const roleMap = new Map(roles.map((r) => [r.name.toUpperCase(), r.countsTowardsManpower]));
                  const userRoleMap = new Map(users.map((u) => [u.userId, u.role]));
                  for (const uid of uniqueUsers) {
                    const rName = (userRoleMap.get(uid) || 'EMPLOYEE').toUpperCase();
                    const counts = roleMap.has(rName)
                      ? Boolean(roleMap.get(rName))
                      : !['SUPERVISOR', 'ADMIN', 'SUPER_ADMIN'].includes(rName);
                    if (counts) filled += 1;
                  }
                } else {
                  filled = uniqueUsers.length;
                }
              }

              if (filled >= effective.requiredCount) {
                const reason = `Shift ${matched.shift.name} is full (${filled}/${effective.requiredCount}).`;
                return { accepted: false, code: 'SHIFT_FULL', reason };
              }
            }
          }

          punchEntity.shiftId = matched.shift.id;
          punchEntity.shiftName = matched.shift.name;
          punchEntity.shiftDate = matched.shiftDate;
          punchEntity.shiftType = matched.shift.name;
          await punchRepo.save(punchEntity);

          return {
            accepted: true,
            shift_id: matched.shift.id,
            shift_name: matched.shift.name,
            shift_date: matched.shiftDate,
          };
        };

        const outcome = this.dataSource?.transaction
          ? await this.dataSource.transaction(async (manager) =>
              executeInManager(
                manager.getRepository(AttendancePunchEntity),
                manager.getRepository(ShiftManpowerEntity),
                manager.getRepository(UserEntity),
                manager.getRepository(RoleEntity),
                (sql, p) => manager.query(sql, p),
              ),
            )
          : await executeInManager(
              this.punchRepository,
              this.shiftManpowerRepository,
              this.userRepository,
              this.roleRepository,
            );

        if (!outcome.accepted) {
          await this.logPunchRejection({
            punchUuid: punchEntity.punchUuid,
            userId: punchEntity.userId,
            siteCode,
            shiftId: matched.shift.id,
            shiftName: matched.shift.name,
            shiftDate: matched.shiftDate,
            type: punchEntity.type,
            method: punchEntity.method,
            markedByUserId: punchEntity.markedByUserId,
            code: outcome.code!,
            reason: outcome.reason!,
            punchTimeUtc: punchTime,
          });
        }
        return outcome;
      });
    }

    // PunchType.OUT: Never blocked by count, but rejected if its IN was rejected or deleted
    const recentIns = await this.punchRepository.find({
      where: {
        userId: punchEntity.userId,
        type: PunchType.IN,
        deletedAt: IsNull(),
      },
      order: { punchTimeUtc: 'DESC' },
      take: 5,
    });

    let matchingIn: AttendancePunchEntity | null = null;
    for (const candidate of recentIns) {
      if (candidate.punchTimeUtc.getTime() > punchTime.getTime()) continue;
      const candidateShiftDate = candidate.shiftDate || candidate.dateLocal;
      if (candidate.shiftId) {
        const s =
          activeShifts.find((sh) => sh.id === candidate.shiftId) ||
          (this.siteShiftRepository
            ? await this.siteShiftRepository.findOne({ where: { id: candidate.shiftId } })
            : null);
        if (s) {
          const bounds = getShiftBoundsUtcMs(s, candidateShiftDate);
          if (punchTime.getTime() <= bounds.checkoutEndUtcMs) {
            matchingIn = candidate;
            break;
          }
        }
      } else if (candidateShiftDate === punchEntity.dateLocal) {
        matchingIn = candidate;
        break;
      }
    }

    if (!matchingIn) {
      const yesterday = addDaysYmd(punchEntity.dateLocal, -1);
      const deletedIn = await this.punchRepository.findOne({
        where: {
          userId: punchEntity.userId,
          type: PunchType.IN,
          shiftDate: In([punchEntity.dateLocal, yesterday]),
          deletedAt: Not(IsNull()),
        },
        order: { punchTimeUtc: 'DESC' },
      });

      const code = deletedIn ? 'REMOVED_FROM_SHIFT' : 'NO_ACTIVE_SHIFT';
      const reason = deletedIn
        ? 'Your punch-in was removed by a supervisor.'
        : 'No active punch-in found for this shift.';

      await this.logPunchRejection({
        punchUuid: punchEntity.punchUuid,
        userId: punchEntity.userId,
        siteCode,
        shiftId: deletedIn?.shiftId ?? null,
        shiftName: deletedIn?.shiftName ?? null,
        shiftDate: deletedIn?.shiftDate ?? punchEntity.dateLocal,
        type: punchEntity.type,
        method: punchEntity.method,
        markedByUserId: punchEntity.markedByUserId,
        code,
        reason,
        punchTimeUtc: punchTime,
      });
      return { accepted: false, code, reason };
    }

    punchEntity.shiftId = matchingIn.shiftId ?? null;
    punchEntity.shiftName = matchingIn.shiftName ?? null;
    punchEntity.shiftDate = matchingIn.shiftDate || matchingIn.dateLocal;
    punchEntity.shiftType = matchingIn.shiftName || matchingIn.shiftType;
    if (matchingIn.siteCode && punchEntity.locationType === LocationType.OFFICE) {
      punchEntity.siteCode = matchingIn.siteCode;
    }

    if (this.dataSource?.transaction) {
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(AttendancePunchEntity).save(punchEntity);
      });
    } else {
      await this.punchRepository.save(punchEntity);
    }

    return {
      accepted: true,
      shift_id: punchEntity.shiftId,
      shift_name: punchEntity.shiftName,
      shift_date: punchEntity.shiftDate,
    };
  }

  async getTodaySiteShifts(caller: AuthenticatedUser, siteCodeRaw: string) {
    const siteCode = (siteCodeRaw || '').trim().toUpperCase();
    if (!siteCode) {
      throw new BadRequestException({ code: 'SITE_CODE_REQUIRED', message: 'site_code is required.' });
    }

    const accessible = await this.getAccessibleSiteCodesForCaller(caller);
    if (accessible && !accessible.has(siteCode)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SITE',
        message: `You do not have access to site ${siteCode}.`,
      });
    }

    const today = formatDateKolkata(new Date());
    const shifts = this.siteShiftRepository
      ? await this.siteShiftRepository.find({
          where: { siteCode, isActive: true },
          order: { startTime: 'ASC', id: 'ASC' },
        })
      : [];

    if (shifts.length === 0) {
      return { site_code: siteCode, date: today, shifts: [] };
    }

    const shiftIds = shifts.map((s) => s.id);
    const [manpowerRows, activeIns, roles] = await Promise.all([
      this.shiftManpowerRepository
        ? this.shiftManpowerRepository.find({
            where: { shiftId: In(shiftIds), effectiveFrom: LessThanOrEqual(today) },
            order: { effectiveFrom: 'DESC', id: 'DESC' },
          })
        : Promise.resolve([]),
      this.punchRepository.find({
        where: {
          siteCode,
          shiftId: In(shiftIds),
          shiftDate: today,
          type: PunchType.IN,
          locationType: LocationType.OFFICE,
          deletedAt: IsNull(),
        },
      }),
      this.roleRepository ? this.roleRepository.find() : Promise.resolve([]),
    ]);

    const effectiveByShift = new Map<number, ShiftManpowerEntity>();
    for (const r of manpowerRows) {
      if (!effectiveByShift.has(r.shiftId)) effectiveByShift.set(r.shiftId, r);
    }

    const roleCountsMap = new Map(roles.map((r) => [r.name.toUpperCase(), r.countsTowardsManpower]));
    const punchUserIds = Array.from(new Set(activeIns.map((p) => p.userId)));
    const punchUsers =
      punchUserIds.length > 0
        ? await this.userRepository.find({
            where: { userId: In(punchUserIds) },
            select: ['userId', 'role'],
          })
        : [];
    const userRoleMap = new Map(punchUsers.map((u) => [u.userId, u.role]));

    const filledByShift = new Map<number, Set<string>>();
    for (const p of activeIns) {
      if (p.shiftId == null) continue;
      const rName = (userRoleMap.get(p.userId) || 'EMPLOYEE').toUpperCase();
      const counts = roleCountsMap.has(rName)
        ? Boolean(roleCountsMap.get(rName))
        : !['SUPERVISOR', 'ADMIN', 'SUPER_ADMIN'].includes(rName);
      if (!counts) continue;
      if (!filledByShift.has(p.shiftId)) filledByShift.set(p.shiftId, new Set());
      filledByShift.get(p.shiftId)!.add(p.userId);
    }

    return {
      site_code: siteCode,
      date: today,
      shifts: shifts.map((s) => {
        const eff = effectiveByShift.get(s.id);
        const required = eff ? eff.requiredCount : null;
        const filled = filledByShift.get(s.id)?.size ?? 0;
        const remaining = required !== null ? Math.max(required - filled, 0) : null;
        return {
          shift_id: s.id,
          name: s.name,
          start_time: s.startTime,
          end_time: s.endTime,
          crosses_midnight: Boolean(s.crossesMidnight),
          duty_minutes: s.dutyMinutes,
          ot_enabled: Boolean(s.otEnabled),
          ot_after_minutes: s.otAfterMinutes,
          early_entry_minutes: s.earlyEntryMinutes,
          late_entry_minutes: s.lateEntryMinutes,
          checkout_grace_minutes: s.checkoutGraceMinutes,
          required,
          filled,
          remaining,
        };
      }),
    };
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
    const policy = await this.getPunchPolicySettings();

    for (const item of items) {
      if (!item.punch_uuid || !item.date_local || !item.type || !item.punch_time_utc) {
        results.push({
          punch_uuid: item.punch_uuid || 'unknown',
          status: PunchSyncStatus.REJECTED,
          code: 'INVALID_PAYLOAD',
          reason: 'Missing required punch fields.',
        });
        continue;
      }

      if (this.isAppVersionBlocked(item.app_version, item.punch_time_utc, policy)) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          code: 'APP_UPDATE_REQUIRED',
          reason: `App update required. Please update to version ${policy.minAppVersionForPunch} or later.`,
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
      const parsedFrames = this.parseFrameScores(item.frame_scores);
      const frameFloor = threshold * policy.minFrameFloorRatio;
      const minFrame = parsedFrames.length > 0 ? Math.min(...parsedFrames) : null;

      if (policy.enforceScorePolicySelf) {
        if (rawBest === null) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'MISSING_SCORE',
            reason: 'Missing raw face match score.',
          });
          continue;
        }
        if (rawBest < threshold) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'LOW_SCORE',
            reason: 'Face match score is below the site threshold.',
          });
          continue;
        }
        if (minFrame !== null && minFrame < frameFloor) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'LOW_FRAME_SCORE',
            reason: 'One or more captured frames fell below the minimum frame floor.',
          });
          continue;
        }
      }

      const resolvedSiteCode = await this.resolveSiteCodeForSelfPunch(
        userId,
        user?.siteCode || 'DEFAULT_OFFICE',
        item.latitude,
        item.longitude,
      );

      // Compute review flags (flag only by default, unless enforce_score_policy_self is enabled)
      const flags: string[] = [];
      if (rawBest === null || parsedFrames.length === 0) {
        flags.push('FLAG_NO_SCORE');
      }
      if (minFrame !== null && minFrame < frameFloor) {
        flags.push('FLAG_LOW_FRAME');
      }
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

      const outcome = await this.processAndSavePunchWithShiftLock({
        punchEntity,
        targetUserRole: user?.role,
        requestedShiftId: item.shift_id ?? null,
      });

      if (!outcome.accepted) {
        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.REJECTED,
          code: outcome.code,
          reason: outcome.reason || 'Punch rejected.',
        });
        continue;
      }

      affectedDates.add(outcome.shift_date || item.date_local);

      results.push({
        punch_uuid: item.punch_uuid,
        status: PunchSyncStatus.ACCEPTED,
        reason: null,
        shift_id: outcome.shift_id ?? null,
        shift_name: outcome.shift_name ?? null,
        shift_date: outcome.shift_date ?? item.date_local,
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
      where: [
        { userId, shiftDate: dateLocal, deletedAt: IsNull() },
        { userId, shiftDate: IsNull(), dateLocal, deletedAt: IsNull() },
      ],
      order: { punchTimeUtc: 'ASC' },
    });

    const inPunches = punches.filter((p) => p.type === PunchType.IN);
    const outPunches = punches.filter((p) => p.type === PunchType.OUT);

    const firstIn = inPunches.length > 0 ? inPunches[0].punchTimeUtc : null;
    const lastOut = outPunches.length > 0 ? outPunches[outPunches.length - 1].punchTimeUtc : null;
    const shiftId = inPunches.length > 0 && inPunches[0].shiftId != null ? inPunches[0].shiftId : null;
    const shiftType =
      inPunches.length > 0 && (inPunches[0].shiftName || inPunches[0].shiftType)
        ? inPunches[0].shiftName || inPunches[0].shiftType
        : 'GENERAL';

    let cutoffUtcMs: number;
    const shiftEntity =
      shiftId != null && this.siteShiftRepository
        ? await this.siteShiftRepository.findOne({ where: { id: shiftId } })
        : null;

    if (shiftEntity) {
      cutoffUtcMs = getShiftBoundsUtcMs(shiftEntity, dateLocal).checkoutEndUtcMs;
    } else {
      // Legacy cutoff in IST
      const [year, month, day] = dateLocal.split('-').map(Number);
      const nextDayDate = new Date(Date.UTC(year, month - 1, day + 1));
      let cutoffHourIst = 3; // General: 03:00 AM next day
      if (shiftType === 'EVENING') cutoffHourIst = 6; // Evening: 06:00 AM next day
      if (shiftType === 'NIGHT') cutoffHourIst = 12; // Night: 12:00 PM noon next day

      cutoffUtcMs =
        Date.UTC(
          nextDayDate.getUTCFullYear(),
          nextDayDate.getUTCMonth(),
          nextDayDate.getUTCDate(),
          cutoffHourIst,
          0,
          0,
        ) -
        5.5 * 3600 * 1000;
    }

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
        shiftId,
        siteCode: resolvedDaySiteCode,
      });
    } else {
      dayRecord.inTime = firstIn;
      dayRecord.outTime = lastOut;
      dayRecord.status = status;
      dayRecord.timeUnverified = timeUnverified;
      dayRecord.shiftType = shiftType;
      dayRecord.shiftId = shiftId;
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
    if (this.siteSupervisorRepository) {
      const supSites = await this.siteSupervisorRepository.find({ where: { userId: caller.userId } });
      supSites.forEach((s) => codes.add(s.siteCode));
    }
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

    const [photos, days, todayInPunches] =
      targetIds.length > 0
        ? await Promise.all([
            this.photoRepository.find({ where: { userId: In(targetIds), isActive: true } }),
            this.dayRepository.find({ where: { userId: In(targetIds), date: todayIst } }),
            this.punchRepository.find({
              where: [
                { userId: In(targetIds), shiftDate: todayIst, type: PunchType.IN, deletedAt: IsNull() },
                { userId: In(targetIds), shiftDate: IsNull(), dateLocal: todayIst, type: PunchType.IN, deletedAt: IsNull() },
              ],
            }),
          ])
        : [[], [], []];

    const photoMap = new Map<string, UserPhotoEntity>();
    for (const p of photos) {
      const prev = photoMap.get(p.userId);
      if (!prev || p.version > prev.version) photoMap.set(p.userId, p);
    }
    const dayMap = new Map(days.map((d) => [d.userId, d]));
    const inPunchMap = new Map(todayInPunches.map((p) => [p.userId, p]));

    return {
      site_code: siteCode,
      date_local: todayIst,
      employees: rosterUsers.map((u) => {
        const photo = photoMap.get(u.userId);
        const day = dayMap.get(u.userId);
        const inPunch = inPunchMap.get(u.userId);
        return {
          user_id: u.userId,
          display_name: u.name,
          has_photo: Boolean(photo),
          photo_hash: photo?.hash ?? null,
          photo_version: photo?.version ?? null,
          in_time: day?.inTime ? day.inTime.toISOString() : null,
          out_time: day?.outTime ? day.outTime.toISOString() : null,
          in_punch_uuid: inPunch?.punchUuid ?? null,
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
    const canRoaming = this.permissionsService?.hasPermissions
      ? await this.permissionsService.hasPermissions(caller.role, ['roaming.punch'])
      : false;
    const toleranceM = Number(process.env.PROXY_GEOFENCE_TOLERANCE_M ?? 25) || 0;
    const policy = await this.getPunchPolicySettings();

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
      try {
        if (!item.punch_uuid || !item.target_user_id || !item.site_code || !item.date_local || !item.type || !item.punch_time_utc) {
          results.push({
            punch_uuid: item.punch_uuid || 'unknown',
            status: PunchSyncStatus.REJECTED,
            code: 'INVALID_PAYLOAD',
            reason: 'Missing required proxy punch fields.',
          });
          continue;
        }

        if (this.isAppVersionBlocked(item.app_version, item.punch_time_utc, policy)) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'APP_UPDATE_REQUIRED',
            reason: `App update required. Please update to version ${policy.minAppVersionForPunch} or later.`,
          });
          continue;
        }

        if (item.target_user_id.trim().toUpperCase() === caller.userId.trim().toUpperCase()) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'SELF_PROXY_FORBIDDEN',
            reason: 'Supervisors cannot mark their own attendance through proxy flow.',
          });
          continue;
        }

        if (accessible && !accessible.has(item.site_code)) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'FORBIDDEN_SITE',
            reason: `You do not have access to site ${item.site_code}.`,
          });
          continue;
        }

        const targetUser = await this.userRepository.findOne({ where: { userId: item.target_user_id } });
        if (!targetUser || targetUser.status !== UserStatus.ACTIVE) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'TARGET_INACTIVE',
            reason: 'Target employee is not active.',
          });
          continue;
        }

        const targetSites = await this.getUserAssignedSiteCodes(targetUser);
        if (accessible && !Array.from(targetSites).some((s) => accessible.has(s))) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'FORBIDDEN_SITE',
            reason: 'Target employee belongs to a site outside your access.',
          });
          continue;
        }
        if (!targetSites.has(item.site_code)) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'TARGET_NOT_ASSIGNED',
            reason: `Employee ${item.target_user_id} is not assigned to site ${item.site_code}.`,
          });
          continue;
        }

        const site = await this.officeConfigRepository.findOne({ where: { officeId: item.site_code } });
        if (!site || site.isActive === false) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'TARGET_NOT_ASSIGNED',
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
        const isWithinGeofence = markerDist <= Number(site.radiusM || 100) + toleranceM;
        if (!isWithinGeofence && !canRoaming) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'OUTSIDE_GEOFENCE',
            reason: 'Supervisor is outside the selected site geofence.',
          });
          continue;
        }
        const resolvedProxyLocationType = isWithinGeofence
          ? LocationType.OFFICE
          : LocationType.NEW_LOCATION;

        if (!item.ref_user_id || item.ref_user_id.trim().toUpperCase() !== targetUser.userId.trim().toUpperCase()) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'REF_MISMATCH_USER',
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
            code: 'NO_PHOTO',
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

        // One IN per target employee per date_local when no site shifts exist;
        // when site shifts exist, processAndSavePunchWithShiftLock enforces shift-level rules.
        if (item.type === PunchType.IN) {
          const siteHasShifts =
            this.siteShiftRepository &&
            (await this.siteShiftRepository.count({
              where: { siteCode: item.site_code, isActive: true },
            })) > 0;
          if (!siteHasShifts) {
            const existingSameType = await this.punchRepository.findOne({
              where: {
                userId: targetUser.userId,
                dateLocal: item.date_local,
                type: PunchType.IN,
                deletedAt: IsNull(),
              },
            });
            if (existingSameType) {
              results.push({
                punch_uuid: item.punch_uuid,
                status: PunchSyncStatus.REJECTED,
                code: 'DUPLICATE_DAY_PUNCH',
                reason: `Target employee already has a ${item.type} punch for ${item.date_local}.`,
              });
              continue;
            }
          }
        }

        const threshold = site.matchThreshold ? Number(site.matchThreshold) : 0.46;
        const rawBest = this.extractRawBestScore(item);
        const parsedFrames = this.parseFrameScores(item.frame_scores);
        const frameFloor = threshold * policy.minFrameFloorRatio;
        const minFrame = parsedFrames.length > 0 ? Math.min(...parsedFrames) : null;

        if (rawBest === null) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'MISSING_SCORE',
            reason: 'Missing raw face match score.',
          });
          continue;
        }
        if (rawBest < threshold) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'LOW_SCORE',
            reason: 'Face match score is below the site threshold.',
          });
          continue;
        }
        if (minFrame !== null && minFrame < frameFloor) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: 'LOW_FRAME_SCORE',
            reason: 'One or more captured frames fell below the minimum frame floor.',
          });
          continue;
        }

        const flags: string[] = [];
        if (parsedFrames.length === 0) {
          flags.push('FLAG_NO_SCORE');
        }
        if (rawBest < threshold + 0.05) {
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
          locationType: resolvedProxyLocationType,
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

        const outcome = await this.processAndSavePunchWithShiftLock({
          punchEntity,
          targetUserRole: targetUser.role,
          requestedShiftId: item.shift_id ?? null,
        });

        if (!outcome.accepted) {
          results.push({
            punch_uuid: item.punch_uuid,
            status: PunchSyncStatus.REJECTED,
            code: outcome.code,
            reason: outcome.reason || 'Punch rejected.',
          });
          continue;
        }

        affectedUserDates.add(`${targetUser.userId}|${outcome.shift_date || item.date_local}`);

        results.push({
          punch_uuid: item.punch_uuid,
          status: PunchSyncStatus.ACCEPTED,
          reason: null,
          shift_id: outcome.shift_id ?? null,
          shift_name: outcome.shift_name ?? null,
          shift_date: outcome.shift_date ?? item.date_local,
        });
      } catch (err: any) {
        this.logger.warn(
          `Proxy punch item ${item?.punch_uuid || 'unknown'} failed: ${err?.message || 'unexpected error'}`,
        );
        results.push({
          punch_uuid: item?.punch_uuid || 'unknown',
          status: PunchSyncStatus.REJECTED,
          code: 'SERVER_ERROR',
          reason: 'Internal server error processing punch.',
        });
      }
    }

    for (const key of affectedUserDates) {
      const [uId, dLocal] = key.split('|');
      try {
        await this.recalculateDaySummary(uId, dLocal);
      } catch (err: any) {
        this.logger.warn(`Failed recalculating day summary for ${uId} ${dLocal}: ${err?.message}`);
      }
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
      where: { userId, dateLocal: Like(`${month}-%`), deletedAt: IsNull() },
      order: { punchTimeUtc: 'ASC' },
    });

    const days: DaySummaryDto[] = dayEntities.map((d) => ({
      date_local: d.date,
      in_time: d.inTime ? (d.inTime instanceof Date ? d.inTime.toISOString() : new Date(d.inTime).toISOString()) : null,
      out_time: d.outTime ? (d.outTime instanceof Date ? d.outTime.toISOString() : new Date(d.outTime).toISOString()) : null,
      status: d.status,
      time_unverified: d.timeUnverified,
      shift_type: d.shiftType || 'GENERAL',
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
