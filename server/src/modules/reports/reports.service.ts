import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, In, IsNull, LessThanOrEqual, Repository } from 'typeorm';
import * as ExcelJS from 'exceljs';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { AttendancePunchEntity, LocationType, PunchMethod, PunchType } from '../../database/entities/attendance-punch.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { PunchRejectionEntity } from '../../database/entities/punch-rejection.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import {
  calculateOtMinutes,
  formatDateKolkata,
  getShiftBoundsUtcMs,
} from '../attendance/shift-time.util';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../permissions/permissions.service';
import { SiteSnapshotService } from '../attendance/site-snapshot.service';
import {
  ManpowerDailyQueryDto,
  ManpowerDailySiteRowDto,
  ManpowerEmployeesQueryDto,
  ManpowerRangeQueryDto,
} from './dto/reports.dto';

function csvEscape(val: unknown): string {
  const s = val == null ? '' : String(val);
  if (/[,"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(AttendanceDayEntity)
    private readonly dayRepo: Repository<AttendanceDayEntity>,
    @InjectRepository(AttendancePunchEntity)
    private readonly punchRepo: Repository<AttendancePunchEntity>,
    @InjectRepository(OfficeConfigEntity)
    private readonly officeRepo: Repository<OfficeConfigEntity>,
    @InjectRepository(SiteDailySnapshotEntity)
    private readonly snapshotRepo: Repository<SiteDailySnapshotEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(UserSiteEntity)
    private readonly userSiteRepo: Repository<UserSiteEntity>,
    private readonly permissionsService: PermissionsService,
    private readonly siteSnapshotService: SiteSnapshotService,
    private readonly dataSource: DataSource,
    @Optional()
    @InjectRepository(SiteSupervisorEntity)
    private readonly siteSupervisorRepo?: Repository<SiteSupervisorEntity>,
    @Optional()
    @InjectRepository(SiteShiftEntity)
    private readonly siteShiftRepo?: Repository<SiteShiftEntity>,
    @Optional()
    @InjectRepository(ShiftManpowerEntity)
    private readonly shiftManpowerRepo?: Repository<ShiftManpowerEntity>,
    @Optional()
    @InjectRepository(PunchRejectionEntity)
    private readonly punchRejectionRepo?: Repository<PunchRejectionEntity>,
    @Optional()
    @InjectRepository(RoleEntity)
    private readonly roleRepo?: Repository<RoleEntity>,
  ) {}

  private getMinutesDiffSql(inCol: string, outCol: string): string {
    const dbType = this.dataSource.options.type;
    if (dbType === 'mssql') {
      return `DATEDIFF(MINUTE, ${inCol}, ${outCol})`;
    }
    if (dbType === 'mysql' || dbType === 'mariadb') {
      return `TIMESTAMPDIFF(MINUTE, ${inCol}, ${outCol})`;
    }
    return `(julianday(${outCol}) - julianday(${inCol})) * 1440.0`;
  }

  private async getAccessibleSiteCodes(caller?: AuthenticatedUser): Promise<Set<string> | null> {
    if (!caller) return null;
    const allSites = await this.permissionsService.hasPermissions(caller.role, ['scope.all_sites']);
    if (allSites) return null;

    const codes = new Set<string>();
    if (caller.siteCode) codes.add(caller.siteCode);
    const userSites = await this.userSiteRepo.find({ where: { userId: caller.userId } });
    userSites.forEach((us) => codes.add(us.siteCode));
    const created = await this.officeRepo.find({ where: { createdBy: caller.userId } });
    created.forEach((s) => codes.add(s.officeId));
    if (this.siteSupervisorRepo) {
      const supSites = await this.siteSupervisorRepo.find({ where: { userId: caller.userId } });
      supSites.forEach((s) => codes.add(s.siteCode));
    }
    return codes;
  }

  private async resolveTargetSites(
    caller: AuthenticatedUser | undefined,
    siteCodesParam?: string,
  ): Promise<OfficeConfigEntity[]> {
    const accessible = await this.getAccessibleSiteCodes(caller);
    const allSites = await this.officeRepo.find();
    const activeSites = allSites.filter((s) => s.isActive !== false);

    const requested = siteCodesParam
      ? siteCodesParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    if (requested.length > 0 && accessible) {
      const unauthorized = requested.find((code) => !accessible.has(code));
      if (unauthorized) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_SITE',
          message: `You do not have access to site ${unauthorized}.`,
        });
      }
    }

    return activeSites.filter((s) => {
      if (accessible && !accessible.has(s.officeId)) return false;
      if (requested.length > 0 && !requested.includes(s.officeId)) return false;
      return true;
    });
  }

  private enumerateDates(from: string, to: string): string[] {
    const start = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: 'Invalid from/to date range.',
      });
    }
    const diffDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
    if (diffDays > 366) {
      throw new BadRequestException({
        code: 'RANGE_TOO_LARGE',
        message: 'Date range cannot exceed 366 days.',
      });
    }
    const dates: string[] = [];
    for (let i = 0; i < diffDays; i++) {
      const d = new Date(start.getTime() + i * 86_400_000);
      dates.push(d.toISOString().slice(0, 10));
    }
    return dates;
  }

  private getMondayOfWeek(dateStr: string): string {
    const d = new Date(`${dateStr}T00:00:00Z`);
    const day = d.getUTCDay(); // 0=Sun..6=Sat
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(d.getTime() + diffToMonday * 86_400_000);
    return monday.toISOString().slice(0, 10);
  }

  private async getCurrentAssignedCountMap(): Promise<Map<string, number>> {
    const [activeUsers, userSites] = await Promise.all([
      this.userRepo.find({ where: { status: UserStatus.ACTIVE } }),
      this.userSiteRepo.find(),
    ]);
    const activeIds = new Set(activeUsers.map((u) => u.userId));
    const map = new Map<string, Set<string>>();
    for (const u of activeUsers) {
      if (!u.siteCode) continue;
      if (!map.has(u.siteCode)) map.set(u.siteCode, new Set());
      map.get(u.siteCode)!.add(u.userId);
    }
    for (const us of userSites) {
      if (!activeIds.has(us.userId)) continue;
      if (!map.has(us.siteCode)) map.set(us.siteCode, new Set());
      map.get(us.siteCode)!.add(us.userId);
    }
    const counts = new Map<string, number>();
    for (const [k, v] of map.entries()) counts.set(k, v.size);
    return counts;
  }

  async getDailyReport(caller: AuthenticatedUser, query: ManpowerDailyQueryDto) {
    const todayIst = SiteSnapshotService.getCurrentIstDate();
    const targetDate = query.date || todayIst;

    if (targetDate === todayIst) {
      await this.siteSnapshotService.ensureSnapshotForDate(todayIst);
    }

    const sites = await this.resolveTargetSites(caller, query.site_codes);
    const siteCodes = sites.map((s) => s.officeId);

    const [snapshots, currentAssignedMap] = await Promise.all([
      this.snapshotRepo.find({ where: { date: targetDate } }),
      this.getCurrentAssignedCountMap(),
    ]);
    const snapshotBySite = new Map(snapshots.map((s) => [s.siteCode, s]));

    const minutesExpr = this.getMinutesDiffSql('d.in_time', 'd.out_time');
    const qb = this.dayRepo
      .createQueryBuilder('d')
      .select('d.siteCode', 'siteCode')
      .addSelect('d.shiftId', 'shiftId')
      .addSelect('d.shiftType', 'shiftType')
      .addSelect('d.status', 'status')
      .addSelect('COUNT(*)', 'cnt')
      .addSelect('SUM(CASE WHEN d.inTime IS NOT NULL THEN 1 ELSE 0 END)', 'presentCnt')
      .addSelect(
        `SUM(CASE WHEN d.status = 'COMPLETE' AND d.inTime IS NOT NULL AND d.outTime IS NOT NULL THEN ${minutesExpr} ELSE 0 END)`,
        'totalMinutes',
      )
      .where('d.date = :targetDate', { targetDate });

    if (siteCodes.length > 0) {
      qb.andWhere('d.siteCode IN (:...siteCodes)', { siteCodes });
    }
    if (query.shift) {
      qb.andWhere('d.shiftType = :shift', { shift: query.shift.trim().toUpperCase() });
    }

    qb.groupBy('d.siteCode').addGroupBy('d.shiftId').addGroupBy('d.shiftType').addGroupBy('d.status');
    const rawRows = siteCodes.length > 0 ? await qb.getRawMany() : [];

    const aggBySite = new Map<
      string,
      {
        present: number;
        complete: number;
        missed: number;
        minutes: number;
        shifts: { GENERAL: number; EVENING: number; NIGHT: number };
      }
    >();

    for (const r of rawRows) {
      const code = r.siteCode;
      if (!code) continue;
      if (!aggBySite.has(code)) {
        aggBySite.set(code, {
          present: 0,
          complete: 0,
          missed: 0,
          minutes: 0,
          shifts: { GENERAL: 0, EVENING: 0, NIGHT: 0 },
        });
      }
      const bucket = aggBySite.get(code)!;
      const cnt = Number(r.cnt || 0);
      const presentCnt = Number(r.presentCnt || 0);
      const mins = Number(r.totalMinutes || 0);
      bucket.present += presentCnt;
      bucket.minutes += mins;
      if (r.status === 'COMPLETE') bucket.complete += cnt;
      if (r.status === 'MISSED_PUNCH') bucket.missed += cnt;
      const sh = (r.shiftType || 'GENERAL').toUpperCase();
      if (sh === 'EVENING') bucket.shifts.EVENING += presentCnt;
      else if (sh === 'NIGHT') bucket.shifts.NIGHT += presentCnt;
      else bucket.shifts.GENERAL += presentCnt;
    }

    const siteRows: ManpowerDailySiteRowDto[] = sites.map((site) => {
      const snap = snapshotBySite.get(site.officeId);
      const estimated = !snap;
      const required = snap ? snap.requiredManpower : (site.requiredManpower ?? null);
      const assigned = snap ? snap.assignedCount : (currentAssignedMap.get(site.officeId) ?? 0);
      const agg = aggBySite.get(site.officeId) || {
        present: 0,
        complete: 0,
        missed: 0,
        minutes: 0,
        shifts: { GENERAL: 0, EVENING: 0, NIGHT: 0 },
      };
      const absent = Math.max(0, assigned - agg.present);
      const shortfall = required != null ? Math.max(0, required - agg.present) : 0;
      const coveragePct =
        required != null && required > 0
          ? Number(((agg.present / required) * 100).toFixed(1))
          : null;
      const totalHours = Number((agg.minutes / 60).toFixed(2));

      return {
        site_code: site.officeId,
        site_name: site.name,
        required,
        assigned,
        present: agg.present,
        complete: agg.complete,
        missed_punch: agg.missed,
        absent,
        shortfall,
        coverage_pct: coveragePct,
        total_hours: totalHours,
        present_by_shift: agg.shifts,
        estimated,
      };
    });

    const totalRequired = siteRows.some((r) => r.required != null)
      ? siteRows.reduce((acc, r) => acc + (r.required ?? 0), 0)
      : null;
    const totalAssigned = siteRows.reduce((acc, r) => acc + r.assigned, 0);
    const totalPresent = siteRows.reduce((acc, r) => acc + r.present, 0);
    const totalComplete = siteRows.reduce((acc, r) => acc + r.complete, 0);
    const totalMissed = siteRows.reduce((acc, r) => acc + r.missed_punch, 0);
    const totalAbsent = siteRows.reduce((acc, r) => acc + r.absent, 0);
    const totalShortfall = totalRequired != null ? Math.max(0, totalRequired - totalPresent) : 0;
    const totalHours = Number(siteRows.reduce((acc, r) => acc + r.total_hours, 0).toFixed(2));

    // Build shift-by-shift rows across all accessible sites
    const siteNameByCode = new Map(sites.map((s) => [s.officeId, s.name]));
    const siteShifts =
      this.siteShiftRepo && siteCodes.length > 0
        ? await this.siteShiftRepo.find({
            where: { siteCode: In(siteCodes), isActive: true },
            order: { siteCode: 'ASC', startTime: 'ASC', name: 'ASC' },
          })
        : [];
    const shiftIds = siteShifts.map((s) => s.id);
    const effectiveManpowerByShift = new Map<number, ShiftManpowerEntity>();
    if (this.shiftManpowerRepo && shiftIds.length > 0) {
      const mpRecords = await this.shiftManpowerRepo.find({
        where: { shiftId: In(shiftIds), effectiveFrom: LessThanOrEqual(targetDate) },
        order: { effectiveFrom: 'DESC', id: 'DESC' },
      });
      for (const mp of mpRecords) {
        if (!effectiveManpowerByShift.has(mp.shiftId)) {
          effectiveManpowerByShift.set(mp.shiftId, mp);
        }
      }
    }

    type ShiftAgg = { present: number; complete: number; missed: number; minutes: number };
    const aggByShiftId = new Map<number, ShiftAgg>();
    const orphanAgg = new Map<string, { siteCode: string; shiftName: string; agg: ShiftAgg }>();
    const siteShiftById = new Map(siteShifts.map((s) => [s.id, s]));
    const siteShiftBySiteAndName = new Map(
      siteShifts.map((s) => [`${s.siteCode}|${s.name.trim().toLowerCase()}`, s]),
    );

    for (const r of rawRows) {
      const code = r.siteCode;
      if (!code) continue;
      const cnt = Number(r.cnt || 0);
      const presentCnt = Number(r.presentCnt || 0);
      const mins = Number(r.totalMinutes || 0);
      const rawShiftId = r.shiftId != null ? Number(r.shiftId) : null;
      const shiftLabel = (r.shiftType || 'GENERAL').trim();

      let matchedShift =
        rawShiftId != null ? siteShiftById.get(rawShiftId) : undefined;
      if (!matchedShift) {
        matchedShift = siteShiftBySiteAndName.get(`${code}|${shiftLabel.toLowerCase()}`);
      }

      if (matchedShift) {
        if (!aggByShiftId.has(matchedShift.id)) {
          aggByShiftId.set(matchedShift.id, { present: 0, complete: 0, missed: 0, minutes: 0 });
        }
        const b = aggByShiftId.get(matchedShift.id)!;
        b.present += presentCnt;
        b.minutes += mins;
        if (r.status === 'COMPLETE') b.complete += cnt;
        if (r.status === 'MISSED_PUNCH') b.missed += cnt;
      } else {
        const key = `${code}|${shiftLabel.toUpperCase()}`;
        if (!orphanAgg.has(key)) {
          orphanAgg.set(key, {
            siteCode: code,
            shiftName: shiftLabel,
            agg: { present: 0, complete: 0, missed: 0, minutes: 0 },
          });
        }
        const b = orphanAgg.get(key)!.agg;
        b.present += presentCnt;
        b.minutes += mins;
        if (r.status === 'COMPLETE') b.complete += cnt;
        if (r.status === 'MISSED_PUNCH') b.missed += cnt;
      }
    }

    const shiftRows: Array<{
      site_code: string;
      site_name: string;
      shift_id: number | null;
      shift_name: string;
      start_time: string | null;
      end_time: string | null;
      required: number | null;
      present: number;
      complete: number;
      missed_punch: number;
      absent: number;
      shortfall: number;
      coverage_pct: number | null;
      total_hours: number;
    }> = [];

    for (const sh of siteShifts) {
      const mp = effectiveManpowerByShift.get(sh.id);
      const req = mp ? mp.requiredCount : null;
      const agg = aggByShiftId.get(sh.id) || { present: 0, complete: 0, missed: 0, minutes: 0 };
      const shortfall = req != null ? Math.max(0, req - agg.present) : 0;
      const absent = shortfall;
      const cov = req != null && req > 0 ? Number(((agg.present / req) * 100).toFixed(1)) : null;
      shiftRows.push({
        site_code: sh.siteCode,
        site_name: siteNameByCode.get(sh.siteCode) || sh.siteCode,
        shift_id: sh.id,
        shift_name: sh.name,
        start_time: sh.startTime,
        end_time: sh.endTime,
        required: req,
        present: agg.present,
        complete: agg.complete,
        missed_punch: agg.missed,
        absent,
        shortfall,
        coverage_pct: cov,
        total_hours: Number((agg.minutes / 60).toFixed(2)),
      });
    }

    for (const orphan of orphanAgg.values()) {
      shiftRows.push({
        site_code: orphan.siteCode,
        site_name: siteNameByCode.get(orphan.siteCode) || orphan.siteCode,
        shift_id: null,
        shift_name: orphan.shiftName,
        start_time: null,
        end_time: null,
        required: null,
        present: orphan.agg.present,
        complete: orphan.agg.complete,
        missed_punch: orphan.agg.missed,
        absent: 0,
        shortfall: 0,
        coverage_pct: null,
        total_hours: Number((orphan.agg.minutes / 60).toFixed(2)),
      });
    }

    const shiftReqTotal = shiftRows.some((r) => r.required != null)
      ? shiftRows.reduce((acc, r) => acc + (r.required ?? 0), 0)
      : totalRequired;
    const shiftShortfallTotal = shiftRows.some((r) => r.required != null)
      ? shiftRows.reduce((acc, r) => acc + r.shortfall, 0)
      : totalShortfall;

    const globalRow: ManpowerDailySiteRowDto = {
      site_code: 'ALL',
      site_name: 'All Sites (Global)',
      required: shiftReqTotal,
      assigned: totalAssigned,
      present: totalPresent,
      complete: totalComplete,
      missed_punch: totalMissed,
      absent: totalAbsent,
      shortfall: shiftShortfallTotal,
      coverage_pct:
        shiftReqTotal != null && shiftReqTotal > 0
          ? Number(((totalPresent / shiftReqTotal) * 100).toFixed(1))
          : null,
      total_hours: totalHours,
      present_by_shift: {
        GENERAL: siteRows.reduce((acc, r) => acc + r.present_by_shift.GENERAL, 0),
        EVENING: siteRows.reduce((acc, r) => acc + r.present_by_shift.EVENING, 0),
        NIGHT: siteRows.reduce((acc, r) => acc + r.present_by_shift.NIGHT, 0),
      },
      estimated: siteRows.some((r) => r.estimated),
    };

    return {
      date: targetDate,
      global: globalRow,
      sites: siteRows,
      shift_rows: shiftRows,
    };
  }

  dailyReportToCsv(report: Awaited<ReturnType<ReportsService['getDailyReport']>>): string {
    const headers = [
      'Date',
      'Site Code',
      'Site Name',
      'Shift',
      'Required',
      'Present',
      'Absent',
      'Missed Punch',
      'Shortfall',
      'Coverage %',
      'Total Hours',
    ];
    const rows = (report.shift_rows || []).map((r) =>
      [
        report.date,
        r.site_code,
        r.site_name,
        r.shift_name,
        r.required ?? '',
        r.present,
        r.absent,
        r.missed_punch,
        r.shortfall,
        r.coverage_pct ?? '',
        r.total_hours,
      ]
        .map(csvEscape)
        .join(','),
    );
    return [headers.join(','), ...rows].join('\r\n');
  }

  async getDailySiteEmployees(
    caller: AuthenticatedUser,
    siteCode: string,
    date?: string,
  ) {
    const targetDate = date || SiteSnapshotService.getCurrentIstDate();
    const accessible = await this.getAccessibleSiteCodes(caller);
    if (accessible && !accessible.has(siteCode)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SITE',
        message: 'You do not have access to this site.',
      });
    }

    const [activeUsers, userSites, days, punches] = await Promise.all([
      this.userRepo.find({ where: { status: UserStatus.ACTIVE } }),
      this.userSiteRepo.find({ where: { siteCode } }),
      this.dayRepo.find({ where: { date: targetDate } }),
      this.punchRepo.find({ where: { dateLocal: targetDate, deletedAt: IsNull() } }),
    ]);

    const assignedViaMap = new Set(userSites.map((us) => us.userId));
    const siteUsers = activeUsers.filter(
      (u) => u.siteCode === siteCode || assignedViaMap.has(u.userId),
    );

    const dayByUser = new Map(days.map((d) => [d.userId, d]));
    const punchesByUser = new Map<string, AttendancePunchEntity[]>();
    for (const p of punches) {
      if (!punchesByUser.has(p.userId)) punchesByUser.set(p.userId, []);
      punchesByUser.get(p.userId)!.push(p);
    }

    const markerIds = Array.from(
      new Set(punches.map((p) => p.markedByUserId).filter((x): x is string => Boolean(x))),
    );
    const markerUsers = markerIds.length > 0 ? await this.userRepo.find() : [];
    const markerNameMap = new Map(markerUsers.map((u) => [u.userId, u.name]));

    const employees = siteUsers.map((u) => {
      const day = dayByUser.get(u.userId);
      const userPunches = punchesByUser.get(u.userId) || [];
      const inPunch = userPunches.find((p) => p.type === PunchType.IN);
      const proxyPunch = userPunches.find((p) => p.method === PunchMethod.SUPERVISOR);

      let status: 'COMPLETE' | 'PRESENT' | 'MISSED_PUNCH' | 'ABSENT' = 'ABSENT';
      if (day?.inTime && day?.outTime) status = 'COMPLETE';
      else if (day?.status === 'MISSED_PUNCH') status = 'MISSED_PUNCH';
      else if (day?.inTime) status = 'PRESENT';

      const hours =
        day?.inTime && day?.outTime
          ? Number(((day.outTime.getTime() - day.inTime.getTime()) / 3_600_000).toFixed(2))
          : 0;

      return {
        user_id: u.userId,
        name: u.name,
        status,
        in_time: day?.inTime ? day.inTime.toISOString() : null,
        out_time: day?.outTime ? day.outTime.toISOString() : null,
        hours,
        method: proxyPunch ? PunchMethod.SUPERVISOR : inPunch?.method || PunchMethod.SELF,
        marked_by_name: proxyPunch?.markedByUserId
          ? markerNameMap.get(proxyPunch.markedByUserId) || proxyPunch.markedByUserId
          : null,
      };
    });

    return {
      date: targetDate,
      site_code: siteCode,
      employees,
    };
  }

  dailySiteEmployeesToCsv(
    data: Awaited<ReturnType<ReportsService['getDailySiteEmployees']>>,
  ): string {
    const headers = ['Date', 'Site Code', 'Employee ID', 'Name', 'Status', 'In Time', 'Out Time', 'Hours', 'Method', 'Marked By'];
    const rows = data.employees.map((e) =>
      [
        data.date,
        data.site_code,
        e.user_id,
        e.name,
        e.status,
        e.in_time || '',
        e.out_time || '',
        e.hours,
        e.method,
        e.marked_by_name || '',
      ]
        .map(csvEscape)
        .join(','),
    );
    return [headers.join(','), ...rows].join('\r\n');
  }

  async getSummaryReport(caller: AuthenticatedUser, query: ManpowerRangeQueryDto) {
    const todayIst = SiteSnapshotService.getCurrentIstDate();
    const to = query.to || todayIst;
    const from =
      query.from ||
      new Date(new Date(`${to}T00:00:00Z`).getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
    const groupBy = query.group_by || 'day';
    const dates = this.enumerateDates(from, to);

    if (dates.includes(todayIst)) {
      await this.siteSnapshotService.ensureSnapshotForDate(todayIst);
    }

    const sites = await this.resolveTargetSites(caller, query.site_codes);
    const siteCodes = sites.map((s) => s.officeId);
    const currentAssignedMap = await this.getCurrentAssignedCountMap();

    const snapshots =
      siteCodes.length > 0
        ? await this.snapshotRepo
            .createQueryBuilder('s')
            .where('s.date >= :from AND s.date <= :to', { from, to })
            .andWhere('s.siteCode IN (:...siteCodes)', { siteCodes })
            .getMany()
        : [];
    const snapMap = new Map(snapshots.map((s) => [`${s.date}|${s.siteCode}`, s]));

    const minutesExpr = this.getMinutesDiffSql('d.in_time', 'd.out_time');
    const dayAggRows =
      siteCodes.length > 0
        ? await this.dayRepo
            .createQueryBuilder('d')
            .select('d.date', 'date')
            .addSelect('d.siteCode', 'siteCode')
            .addSelect('SUM(CASE WHEN d.inTime IS NOT NULL THEN 1 ELSE 0 END)', 'presentCnt')
            .addSelect(
              `SUM(CASE WHEN d.status = 'COMPLETE' AND d.inTime IS NOT NULL AND d.outTime IS NOT NULL THEN ${minutesExpr} ELSE 0 END)`,
              'totalMinutes',
            )
            .where('d.date >= :from AND d.date <= :to', { from, to })
            .andWhere('d.siteCode IN (:...siteCodes)', { siteCodes })
            .groupBy('d.date')
            .addGroupBy('d.siteCode')
            .getRawMany()
        : [];

    const dayAggMap = new Map<string, { present: number; minutes: number }>();
    for (const r of dayAggRows) {
      dayAggMap.set(`${r.date}|${r.siteCode}`, {
        present: Number(r.presentCnt || 0),
        minutes: Number(r.totalMinutes || 0),
      });
    }

    const toPeriodKey = (d: string) => {
      if (groupBy === 'week') return this.getMondayOfWeek(d);
      if (groupBy === 'month') return d.slice(0, 7);
      return d;
    };

    interface Bucket {
      period: string;
      site_code: string;
      site_name: string;
      days: number;
      requiredDays: number;
      assignedDays: number;
      presentDays: number;
      daysUnderstaffed: number;
      totalMinutes: number;
      estimated: boolean;
    }

    const periodSiteBuckets = new Map<string, Bucket>();
    const periodGlobalBuckets = new Map<string, Bucket>();

    for (const dateStr of dates) {
      const period = toPeriodKey(dateStr);
      if (!periodGlobalBuckets.has(period)) {
        periodGlobalBuckets.set(period, {
          period,
          site_code: 'ALL',
          site_name: 'All Sites (Global)',
          days: 0,
          requiredDays: 0,
          assignedDays: 0,
          presentDays: 0,
          daysUnderstaffed: 0,
          totalMinutes: 0,
          estimated: false,
        });
      }
      const gBucket = periodGlobalBuckets.get(period)!;
      gBucket.days += 1;

      let dayReqSum = 0;
      let dayPresSum = 0;

      for (const site of sites) {
        const key = `${period}|${site.officeId}`;
        if (!periodSiteBuckets.has(key)) {
          periodSiteBuckets.set(key, {
            period,
            site_code: site.officeId,
            site_name: site.name,
            days: 0,
            requiredDays: 0,
            assignedDays: 0,
            presentDays: 0,
            daysUnderstaffed: 0,
            totalMinutes: 0,
            estimated: false,
          });
        }
        const sBucket = periodSiteBuckets.get(key)!;
        sBucket.days += 1;

        const snap = snapMap.get(`${dateStr}|${site.officeId}`);
        if (!snap) {
          sBucket.estimated = true;
          gBucket.estimated = true;
        }
        const req = snap ? (snap.requiredManpower ?? 0) : (site.requiredManpower ?? 0);
        const assigned = snap ? snap.assignedCount : (currentAssignedMap.get(site.officeId) ?? 0);
        const agg = dayAggMap.get(`${dateStr}|${site.officeId}`) || { present: 0, minutes: 0 };

        sBucket.requiredDays += req;
        sBucket.assignedDays += assigned;
        sBucket.presentDays += agg.present;
        sBucket.totalMinutes += agg.minutes;
        if (req > 0 && agg.present < req) sBucket.daysUnderstaffed += 1;

        gBucket.requiredDays += req;
        gBucket.assignedDays += assigned;
        gBucket.presentDays += agg.present;
        gBucket.totalMinutes += agg.minutes;
        dayReqSum += req;
        dayPresSum += agg.present;
      }

      if (dayReqSum > 0 && dayPresSum < dayReqSum) {
        gBucket.daysUnderstaffed += 1;
      }
    }

    const formatBucket = (b: Bucket) => ({
      period: b.period,
      site_code: b.site_code,
      site_name: b.site_name,
      manpower_days_required: b.requiredDays,
      manpower_days_present: b.presentDays,
      avg_daily_headcount: b.days > 0 ? Number((b.presentDays / b.days).toFixed(1)) : 0,
      avg_coverage_pct:
        b.requiredDays > 0 ? Number(((b.presentDays / b.requiredDays) * 100).toFixed(1)) : null,
      days_understaffed: b.daysUnderstaffed,
      total_hours: Number((b.totalMinutes / 60).toFixed(2)),
      attendance_pct:
        b.assignedDays > 0 ? Number(((b.presentDays / b.assignedDays) * 100).toFixed(1)) : null,
      estimated: b.estimated,
    });

    return {
      from,
      to,
      group_by: groupBy,
      global: Array.from(periodGlobalBuckets.values()).map(formatBucket),
      by_site: Array.from(periodSiteBuckets.values()).map(formatBucket),
    };
  }

  summaryReportToCsv(report: Awaited<ReturnType<ReportsService['getSummaryReport']>>): string {
    const headers = [
      'Period',
      'Site Code',
      'Site Name',
      'Manpower-Days Required',
      'Manpower-Days Present',
      'Avg Daily Headcount',
      'Avg Coverage %',
      'Days Understaffed',
      'Total Hours',
      'Attendance %',
      'Estimated',
    ];
    const rows = [...report.global, ...report.by_site].map((r) =>
      [
        r.period,
        r.site_code,
        r.site_name,
        r.manpower_days_required,
        r.manpower_days_present,
        r.avg_daily_headcount,
        r.avg_coverage_pct ?? '',
        r.days_understaffed,
        r.total_hours,
        r.attendance_pct ?? '',
        r.estimated ? 'YES' : 'NO',
      ]
        .map(csvEscape)
        .join(','),
    );
    return [headers.join(','), ...rows].join('\r\n');
  }

  async getEmployeesReport(caller: AuthenticatedUser, query: ManpowerEmployeesQueryDto) {
    const todayIst = SiteSnapshotService.getCurrentIstDate();
    const to = query.to || todayIst;
    const from =
      query.from ||
      new Date(new Date(`${to}T00:00:00Z`).getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
    const dates = this.enumerateDates(from, to);
    const totalDays = dates.length;

    const sites = await this.resolveTargetSites(caller, query.site_codes);
    const siteCodeSet = new Set(sites.map((s) => s.officeId));

    const [activeUsers, userSites] = await Promise.all([
      this.userRepo.find({ where: { status: UserStatus.ACTIVE } }),
      this.userSiteRepo.find(),
    ]);

    const userSiteMap = new Map<string, Set<string>>();
    for (const u of activeUsers) {
      userSiteMap.set(u.userId, new Set(u.siteCode ? [u.siteCode] : []));
    }
    for (const us of userSites) {
      if (userSiteMap.has(us.userId)) userSiteMap.get(us.userId)!.add(us.siteCode);
    }

    const inScopeUsers = activeUsers.filter((u) => {
      const sitesForUser = userSiteMap.get(u.userId) || new Set();
      return Array.from(sitesForUser).some((sc) => siteCodeSet.has(sc));
    });

    const userIds = inScopeUsers.map((u) => u.userId);
    const minutesExpr = this.getMinutesDiffSql('d.in_time', 'd.out_time');

    const rawAgg =
      userIds.length > 0
        ? await this.dayRepo
            .createQueryBuilder('d')
            .select('d.userId', 'userId')
            .addSelect('SUM(CASE WHEN d.inTime IS NOT NULL THEN 1 ELSE 0 END)', 'daysPresent')
            .addSelect("SUM(CASE WHEN d.status = 'MISSED_PUNCH' THEN 1 ELSE 0 END)", 'daysMissed')
            .addSelect(
              `SUM(CASE WHEN d.status = 'COMPLETE' AND d.inTime IS NOT NULL AND d.outTime IS NOT NULL THEN ${minutesExpr} ELSE 0 END)`,
              'totalMinutes',
            )
            .where('d.date >= :from AND d.date <= :to', { from, to })
            .andWhere('d.userId IN (:...userIds)', { userIds })
            .groupBy('d.userId')
            .getRawMany()
        : [];

    const aggByUser = new Map<string, { present: number; missed: number; minutes: number }>();
    for (const r of rawAgg) {
      aggByUser.set(r.userId, {
        present: Number(r.daysPresent || 0),
        missed: Number(r.daysMissed || 0),
        minutes: Number(r.totalMinutes || 0),
      });
    }

    const allRows = inScopeUsers
      .map((u) => {
        const agg = aggByUser.get(u.userId) || { present: 0, missed: 0, minutes: 0 };
        const absent = Math.max(0, totalDays - agg.present);
        return {
          user_id: u.userId,
          name: u.name,
          site_code: u.siteCode,
          days_present: agg.present,
          days_absent: absent,
          days_missed_punch: agg.missed,
          total_hours: Number((agg.minutes / 60).toFixed(2)),
          attendance_pct:
            totalDays > 0 ? Number(((agg.present / totalDays) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => a.user_id.localeCompare(b.user_id));

    if (query.format === 'csv') {
      return {
        from,
        to,
        total: allRows.length,
        page: 1,
        limit: allRows.length,
        items: allRows,
      };
    }

    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(query.limit || '50', 10) || 50));
    const offset = (page - 1) * limit;

    return {
      from,
      to,
      total: allRows.length,
      page,
      limit,
      items: allRows.slice(offset, offset + limit),
    };
  }

  employeesReportToCsv(report: Awaited<ReturnType<ReportsService['getEmployeesReport']>>): string {
    const headers = [
      'From',
      'To',
      'Employee ID',
      'Name',
      'Site Code',
      'Days Present',
      'Days Absent',
      'Missed Punches',
      'Total Hours',
      'Attendance %',
    ];
    const rows = report.items.map((r) =>
      [
        report.from,
        report.to,
        r.user_id,
        r.name,
        r.site_code,
        r.days_present,
        r.days_absent,
        r.days_missed_punch,
        r.total_hours,
        r.attendance_pct,
      ]
        .map(csvEscape)
        .join(','),
    );
    return [headers.join(','), ...rows].join('\r\n');
  }

  private sanitizeSheetName(raw: string, used: Set<string>): string {
    const cleaned = (raw || 'Site')
      .replace(/[\\/*?:[\]]/g, '_')
      .trim()
      .slice(0, 31) || 'Site';
    let candidate = cleaned;
    let idx = 2;
    while (used.has(candidate.toLowerCase())) {
      const suffix = `_${idx++}`;
      candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  }

  private formatIstDateTime(val?: Date | string | null): string {
    if (!val) return '';
    const d = val instanceof Date ? val : new Date(val);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(d);
  }

  private styleHeaderRow(row: ExcelJS.Row) {
    row.font = { bold: true, color: { argb: 'FF0F172A' } };
    row.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEFF6FF' },
    };
    row.eachCell((cell) => {
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  }

  private autoFitColumns(sheet: ExcelJS.Worksheet) {
    sheet.columns.forEach((col) => {
      let maxLen = 12;
      col.eachCell?.({ includeEmpty: false }, (cell) => {
        const val = cell.value == null ? '' : String(cell.value);
        if (val.length + 3 > maxLen) {
          maxLen = Math.min(42, val.length + 3);
        }
      });
      col.width = maxLen;
    });
  }

  async buildDailyWorkbook(
    caller: AuthenticatedUser,
    query: ManpowerDailyQueryDto,
  ): Promise<Buffer> {
    const daily = await this.getDailyReport(caller, { ...query, format: 'json' });
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Attendance Admin';
    workbook.created = new Date();
    const usedNames = new Set<string>();

    const includeGlobalSummary = !query.site_codes || daily.sites.length > 1;
    if (includeGlobalSummary) {
      const summarySheet = workbook.addWorksheet(
        this.sanitizeSheetName('Global Summary', usedNames),
      );
      const titleRow = summarySheet.addRow([
        `Global Manpower & Attendance Summary — ${daily.date}`,
      ]);
      titleRow.font = { bold: true, size: 13 };
      const noteRow = summarySheet.addRow([
        'Note: Registered = active employees assigned to site. Required (Allocation Request) = supervisor-configured headcount target (independent of attendance).',
      ]);
      noteRow.font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
      summarySheet.addRow([]);

      const headerRow = summarySheet.addRow([
        'Site Code',
        'Site Name',
        'Shift',
        'Required',
        'Present',
        'Absent',
        'Missed Punch',
        'Shortfall',
        'Coverage %',
        'Total Hours',
      ]);
      this.styleHeaderRow(headerRow);

      for (const s of daily.shift_rows || []) {
        summarySheet.addRow([
          s.site_code,
          s.site_name,
          s.shift_name,
          s.required ?? '—',
          s.present,
          s.absent,
          s.missed_punch,
          s.shortfall,
          s.coverage_pct != null ? `${s.coverage_pct}%` : '—',
          Number(s.total_hours.toFixed(2)),
        ]);
      }

      const g = daily.global;
      const totalRow = summarySheet.addRow([
        g.site_code,
        g.site_name,
        g.assigned,
        g.present,
        g.complete,
        g.missed_punch,
        g.absent,
        g.required ?? '—',
        g.shortfall,
        g.coverage_pct != null ? `${g.coverage_pct}%` : '—',
        Number(g.total_hours.toFixed(2)),
        `${g.present_by_shift.GENERAL} / ${g.present_by_shift.EVENING} / ${g.present_by_shift.NIGHT}`,
      ]);
      totalRow.font = { bold: true };
      this.autoFitColumns(summarySheet);
    }

    for (const s of daily.sites) {
      const siteData = await this.getDailySiteEmployees(caller, s.site_code, daily.date);
      const sheet = workbook.addWorksheet(
        this.sanitizeSheetName(`${s.site_name} (${s.site_code})`, usedNames),
      );
      const titleRow = sheet.addRow([
        `Site: ${s.site_name} (${s.site_code}) — Date: ${daily.date}`,
      ]);
      titleRow.font = { bold: true, size: 12 };
      const statsLine = sheet.addRow([
        `Registered: ${s.assigned} | Present: ${s.present} | Complete: ${s.complete} | Missed: ${s.missed_punch} | Absent: ${s.absent} | Required (Requested): ${s.required ?? '—'} | Shortfall: ${s.shortfall} | Coverage: ${s.coverage_pct != null ? `${s.coverage_pct}%` : '—'} | Total Hours: ${s.total_hours.toFixed(1)}h`,
      ]);
      statsLine.font = { bold: true, size: 10, color: { argb: 'FF1E40AF' } };
      sheet.addRow([]);

      const headerRow = sheet.addRow([
        'Employee ID',
        'Name',
        'Status',
        'Punch In (IST)',
        'Punch Out (IST)',
        'Hours',
        'Method',
        'Marked By',
      ]);
      this.styleHeaderRow(headerRow);

      for (const emp of siteData.employees) {
        sheet.addRow([
          emp.user_id,
          emp.name,
          emp.status,
          this.formatIstDateTime(emp.in_time),
          this.formatIstDateTime(emp.out_time),
          emp.hours,
          emp.method,
          emp.marked_by_name || '',
        ]);
      }
      this.autoFitColumns(sheet);
    }

    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async buildRangeWorkbook(
    caller: AuthenticatedUser,
    query: ManpowerRangeQueryDto,
  ): Promise<Buffer> {
    const summary = await this.getSummaryReport(caller, { ...query, format: 'json' });
    const targetSites = await this.resolveTargetSites(caller, query.site_codes);
    const { from, to } = summary;

    // Enumerate dates in range
    const dateList: string[] = [];
    const cur = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    while (cur <= end) {
      dateList.push(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    const daysCount = Math.max(1, dateList.length);

    const [activeUsers, userSites, days, punches, allUsers] = await Promise.all([
      this.userRepo.find({ where: { status: UserStatus.ACTIVE } }),
      this.userSiteRepo.find(),
      this.dayRepo.find({ where: { date: Between(from, to) } }),
      this.punchRepo.find({ where: { dateLocal: Between(from, to), deletedAt: IsNull() } }),
      this.userRepo.find(),
    ]);

    const userNameMap = new Map(allUsers.map((u) => [u.userId, u.name]));
    const siteMapByUser = new Map<string, Set<string>>();
    for (const us of userSites) {
      if (!siteMapByUser.has(us.userId)) siteMapByUser.set(us.userId, new Set());
      siteMapByUser.get(us.userId)!.add(us.siteCode);
    }

    const dayByUserDate = new Map<string, AttendanceDayEntity>();
    for (const d of days) {
      dayByUserDate.set(`${d.userId}|${d.date}`, d);
    }

    const proxyByUserDate = new Map<string, AttendancePunchEntity>();
    for (const p of punches) {
      if (p.method === PunchMethod.SUPERVISOR) {
        proxyByUserDate.set(`${p.userId}|${p.dateLocal}`, p);
      }
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Attendance Admin';
    workbook.created = new Date();
    const usedNames = new Set<string>();

    const siteRollups = targetSites.map((site) => {
      const siteCode = site.officeId;
      const siteUsers = activeUsers
        .filter(
          (u) =>
            u.siteCode === siteCode || siteMapByUser.get(u.userId)?.has(siteCode),
        )
        .sort((a, b) => a.userId.localeCompare(b.userId));

      let presentDays = 0;
      let completeDays = 0;
      let missedDays = 0;
      let absentDays = 0;
      let totalHours = 0;
      const activeDateSet = new Set<string>();

      const employeeTally = siteUsers.map((u) => {
        let empPresent = 0;
        let empComplete = 0;
        let empMissed = 0;
        let empAbsent = 0;
        let empHours = 0;

        for (const dt of dateList) {
          const d = dayByUserDate.get(`${u.userId}|${dt}`);
          if (d?.inTime) {
            empPresent += 1;
            activeDateSet.add(dt);
            if (d.outTime) {
              empComplete += 1;
              empHours += (d.outTime.getTime() - d.inTime.getTime()) / 3_600_000;
            } else if (d.status === 'MISSED_PUNCH') {
              empMissed += 1;
            }
          } else if (d?.status === 'MISSED_PUNCH') {
            empMissed += 1;
          } else {
            empAbsent += 1;
          }
        }

        presentDays += empPresent;
        completeDays += empComplete;
        missedDays += empMissed;
        absentDays += empAbsent;
        totalHours += empHours;

        return {
          user_id: u.userId,
          name: u.name,
          days_present: empPresent,
          days_complete: empComplete,
          days_missed: empMissed,
          days_absent: empAbsent,
          total_hours: Number(empHours.toFixed(2)),
          attendance_pct: Number(((empPresent / daysCount) * 100).toFixed(1)),
        };
      });

      const reqPerDay = site.requiredManpower ?? null;
      const requiredDays = reqPerDay != null ? reqPerDay * daysCount : null;
      const shortfallDays =
        requiredDays != null ? Math.max(0, requiredDays - presentDays) : 0;
      const avgCoveragePct =
        requiredDays != null && requiredDays > 0
          ? Number(((presentDays / requiredDays) * 100).toFixed(1))
          : null;

      return {
        site,
        registered: siteUsers.length,
        activeDaysCount: activeDateSet.size,
        possiblePersonDays: siteUsers.length * daysCount,
        siteUsers,
        employeeTally,
        presentDays,
        completeDays,
        missedDays,
        absentDays,
        requiredDays,
        shortfallDays,
        avgCoveragePct,
        totalHours: Number(totalHours.toFixed(2)),
      };
    });

    const includeGlobalSummary = !query.site_codes || targetSites.length > 1;
    if (includeGlobalSummary) {
      const summarySheet = workbook.addWorksheet(
        this.sanitizeSheetName('Global Summary', usedNames),
      );
      const titleRow = summarySheet.addRow([
        `Global Manpower & Attendance Summary — ${from} to ${to} (${daysCount} day(s))`,
      ]);
      titleRow.font = { bold: true, size: 13 };
      const noteRow = summarySheet.addRow([
        'Note: Registered = active employees assigned to site. Required (Allocation Request) = supervisor-configured headcount target (independent of attendance).',
      ]);
      noteRow.font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
      summarySheet.addRow([]);

      const headerRow = summarySheet.addRow([
        'Site Code',
        'Site Name',
        'Registered',
        'Range Days',
        'Active Days',
        'Present (Person-Days)',
        'Total Possible (Person-Days)',
        'Avg Daily Present',
        'Complete (Person-Days)',
        'Missed (Person-Days)',
        'Absent (Person-Days)',
        'Required (Person-Days)',
        'Shortfall (Person-Days)',
        'Avg Coverage %',
        'Total Hours',
      ]);
      this.styleHeaderRow(headerRow);

      let gReg = 0;
      let gPossible = 0;
      let gPres = 0;
      let gComp = 0;
      let gMiss = 0;
      let gAbs = 0;
      let gReq = 0;
      let hasReq = false;
      let gShort = 0;
      let gHrs = 0;

      for (const r of siteRollups) {
        gReg += r.registered;
        gPossible += r.possiblePersonDays;
        gPres += r.presentDays;
        gComp += r.completeDays;
        gMiss += r.missedDays;
        gAbs += r.absentDays;
        if (r.requiredDays != null) {
          gReq += r.requiredDays;
          hasReq = true;
        }
        gShort += r.shortfallDays;
        gHrs += r.totalHours;

        summarySheet.addRow([
          r.site.officeId,
          r.site.name,
          r.registered,
          daysCount,
          `${r.activeDaysCount} / ${daysCount}`,
          r.presentDays,
          r.possiblePersonDays,
          Number((r.presentDays / daysCount).toFixed(1)),
          r.completeDays,
          r.missedDays,
          r.absentDays,
          r.requiredDays ?? '—',
          r.shortfallDays,
          r.avgCoveragePct != null ? `${r.avgCoveragePct}%` : '—',
          r.totalHours,
        ]);
      }

      const gCov =
        hasReq && gReq > 0 ? `${((gPres / gReq) * 100).toFixed(1)}%` : '—';
      const totalRow = summarySheet.addRow([
        'ALL',
        'Global Total',
        gReg,
        daysCount,
        '—',
        gPres,
        gPossible,
        Number((gPres / daysCount).toFixed(1)),
        gComp,
        gMiss,
        gAbs,
        hasReq ? gReq : '—',
        gShort,
        gCov,
        Number(gHrs.toFixed(2)),
      ]);
      totalRow.font = { bold: true };
      this.autoFitColumns(summarySheet);
    }

    for (const r of siteRollups) {
      const sheet = workbook.addWorksheet(
        this.sanitizeSheetName(`${r.site.name} (${r.site.officeId})`, usedNames),
      );
      const titleRow = sheet.addRow([
        `Site: ${r.site.name} (${r.site.officeId}) — Period: ${from} to ${to} (${daysCount} day(s))`,
      ]);
      titleRow.font = { bold: true, size: 12 };
      const statsLine = sheet.addRow([
        `Registered: ${r.registered} | Active Days: ${r.activeDaysCount}/${daysCount} | Present (Person-Days): ${r.presentDays}/${r.possiblePersonDays} | Complete: ${r.completeDays} | Missed: ${r.missedDays} | Absent: ${r.absentDays} | Required (Requested): ${r.requiredDays ?? '—'} | Shortfall: ${r.shortfallDays} | Avg Coverage: ${r.avgCoveragePct != null ? `${r.avgCoveragePct}%` : '—'} | Total Hours: ${r.totalHours.toFixed(1)}h`,
      ]);
      statsLine.font = { bold: true, size: 10, color: { argb: 'FF1E40AF' } };
      sheet.addRow([]);

      // Section 1: Employee Tally Rollup
      const tallyTitle = sheet.addRow(['Employee Tally']);
      tallyTitle.font = { bold: true, size: 11 };
      const tallyHeader = sheet.addRow([
        'Employee ID',
        'Name',
        'Days Present',
        'Complete Days',
        'Missed Punches',
        'Absent Days',
        'Total Hours',
        'Attendance %',
      ]);
      this.styleHeaderRow(tallyHeader);

      for (const emp of r.employeeTally) {
        sheet.addRow([
          emp.user_id,
          emp.name,
          emp.days_present,
          emp.days_complete,
          emp.days_missed,
          emp.days_absent,
          emp.total_hours,
          `${emp.attendance_pct}%`,
        ]);
      }

      sheet.addRow([]);

      // Section 2: Daily IN/OUT Log
      const logTitle = sheet.addRow(['Daily Punch Log']);
      logTitle.font = { bold: true, size: 11 };
      const logHeader = sheet.addRow([
        'Date',
        'Employee ID',
        'Name',
        'Status',
        'Punch In (IST)',
        'Punch Out (IST)',
        'Hours',
        'Shift',
        'Method',
        'Marked By',
      ]);
      this.styleHeaderRow(logHeader);

      for (const dt of dateList) {
        for (const u of r.siteUsers) {
          const d = dayByUserDate.get(`${u.userId}|${dt}`);
          const proxy = proxyByUserDate.get(`${u.userId}|${dt}`);
          let status = 'ABSENT';
          if (d?.inTime && d?.outTime) status = 'COMPLETE';
          else if (d?.status === 'MISSED_PUNCH') status = 'MISSED_PUNCH';
          else if (d?.inTime) status = 'PRESENT';

          const hours =
            d?.inTime && d?.outTime
              ? Number(((d.outTime.getTime() - d.inTime.getTime()) / 3_600_000).toFixed(2))
              : 0;

          sheet.addRow([
            dt,
            u.userId,
            u.name,
            status,
            this.formatIstDateTime(d?.inTime),
            this.formatIstDateTime(d?.outTime),
            hours,
            d?.shiftType || 'GENERAL',
            proxy ? PunchMethod.SUPERVISOR : PunchMethod.SELF,
            proxy?.markedByUserId
              ? userNameMap.get(proxy.markedByUserId) || proxy.markedByUserId
              : '',
          ]);
        }
      }

      this.autoFitColumns(sheet);
    }

    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async getShortageReport(
    caller: AuthenticatedUser | undefined,
    dateRaw?: string,
    siteCodesParam?: string,
  ) {
    const targetDate = (dateRaw || formatDateKolkata(new Date())).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      throw new BadRequestException({ code: 'INVALID_DATE', message: 'date must be YYYY-MM-DD.' });
    }

    const targetSites = await this.resolveTargetSites(caller, siteCodesParam);
    const siteCodes = targetSites.map((s) => s.officeId);
    if (siteCodes.length === 0) {
      return { date: targetDate, rows: [] };
    }

    const shifts = this.siteShiftRepo
      ? await this.siteShiftRepo.find({
          where: { siteCode: In(siteCodes), isActive: true },
          order: { siteCode: 'ASC', startTime: 'ASC', id: 'ASC' },
        })
      : [];

    if (shifts.length === 0) {
      return { date: targetDate, rows: [] };
    }

    const shiftIds = shifts.map((s) => s.id);
    const [manpowerRows, activeIns, roles] = await Promise.all([
      this.shiftManpowerRepo
        ? this.shiftManpowerRepo.find({
            where: { shiftId: In(shiftIds), effectiveFrom: LessThanOrEqual(targetDate) },
            order: { effectiveFrom: 'DESC', id: 'DESC' },
          })
        : Promise.resolve([]),
      this.punchRepo.find({
        where: {
          siteCode: In(siteCodes),
          shiftId: In(shiftIds),
          shiftDate: targetDate,
          type: PunchType.IN,
          locationType: LocationType.OFFICE,
          deletedAt: IsNull(),
        },
      }),
      this.roleRepo ? this.roleRepo.find() : Promise.resolve([]),
    ]);

    const effectiveByShift = new Map<number, ShiftManpowerEntity>();
    for (const r of manpowerRows) {
      if (!effectiveByShift.has(r.shiftId)) effectiveByShift.set(r.shiftId, r);
    }

    const roleCountsMap = new Map(roles.map((r) => [r.name.toUpperCase(), r.countsTowardsManpower]));
    const punchUserIds = Array.from(new Set(activeIns.map((p) => p.userId)));
    const punchUsers =
      punchUserIds.length > 0
        ? await this.userRepo.find({
            where: { userId: In(punchUserIds) },
            select: ['userId', 'role'],
          })
        : [];
    const userRoleMap = new Map(punchUsers.map((u) => [u.userId, u.role]));

    const markedBySiteShift = new Map<string, Set<string>>();
    for (const p of activeIns) {
      if (!p.siteCode || p.shiftId == null) continue;
      const rName = (userRoleMap.get(p.userId) || 'EMPLOYEE').toUpperCase();
      const counts = roleCountsMap.has(rName)
        ? Boolean(roleCountsMap.get(rName))
        : !['SUPERVISOR', 'ADMIN', 'SUPER_ADMIN'].includes(rName);
      if (!counts) continue;
      const key = `${p.siteCode}|${p.shiftId}`;
      if (!markedBySiteShift.has(key)) markedBySiteShift.set(key, new Set());
      markedBySiteShift.get(key)!.add(p.userId);
    }

    const siteNameMap = new Map(targetSites.map((s) => [s.officeId, s.name]));
    const nowMs = Date.now();

    const rows = shifts.map((shift) => {
      const eff = effectiveByShift.get(shift.id);
      const approved = eff ? eff.approvedCount : null;
      const required = eff ? eff.requiredCount : null;
      const marked = markedBySiteShift.get(`${shift.siteCode}|${shift.id}`)?.size ?? 0;
      const shortage = required !== null ? Math.max(required - marked, 0) : 0;

      const startUtcMs = getShiftBoundsUtcMs(shift, targetDate).startUtcMs;
      const hasStarted = nowMs >= startUtcMs;

      let flag: 'UPCOMING' | 'GREEN' | 'YELLOW' | 'RED';
      if (!hasStarted) {
        flag = 'UPCOMING';
      } else if (required === null || shortage === 0) {
        flag = 'GREEN';
      } else if (shortage <= 0.05 * required) {
        flag = 'YELLOW';
      } else {
        flag = 'RED';
      }

      return {
        site_name: siteNameMap.get(shift.siteCode) || shift.siteCode,
        site_code: shift.siteCode,
        shift_id: shift.id,
        shift_name: shift.name,
        start_time: shift.startTime,
        end_time: shift.endTime,
        approved,
        required,
        marked,
        shortage,
        flag,
      };
    });

    return { date: targetDate, rows };
  }

  shortageReportToCsv(report: {
    date: string;
    rows: Array<{
      site_name: string;
      site_code: string;
      shift_name: string;
      approved: number | null;
      required: number | null;
      marked: number;
      shortage: number;
      flag: string;
    }>;
  }): string {
    const header = ['Site Name', 'Site Code', 'Shift', 'Required', 'Marked', 'Shortage', 'Flag'];
    const lines = [header.map(csvEscape).join(',')];
    for (const r of report.rows) {
      lines.push(
        [
          r.site_name,
          r.site_code,
          r.shift_name,
          r.required ?? '',
          r.marked,
          r.shortage,
          r.flag === 'UPCOMING' ? 'Upcoming' : r.flag,
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    return lines.join('\r\n');
  }

  async getTodayByShift(
    caller: AuthenticatedUser | undefined,
    dateRaw?: string,
    siteCodesParam?: string,
  ) {
    const targetDate = (dateRaw || formatDateKolkata(new Date())).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      throw new BadRequestException({ code: 'INVALID_DATE', message: 'date must be YYYY-MM-DD.' });
    }

    const targetSites = await this.resolveTargetSites(caller, siteCodesParam);
    const siteCodes = targetSites.map((s) => s.officeId);
    if (siteCodes.length === 0) {
      return { date: targetDate, sites: [] };
    }

    const [shifts, punches, rejections, allUsers] = await Promise.all([
      this.siteShiftRepo
        ? this.siteShiftRepo.find({
            where: { siteCode: In(siteCodes), isActive: true },
            order: { siteCode: 'ASC', startTime: 'ASC', id: 'ASC' },
          })
        : Promise.resolve([]),
      this.punchRepo.find({
        where: [
          { siteCode: In(siteCodes), shiftDate: targetDate, deletedAt: IsNull() },
          { siteCode: In(siteCodes), shiftDate: IsNull(), dateLocal: targetDate, deletedAt: IsNull() },
        ],
        order: { punchTimeUtc: 'ASC' },
      }),
      this.punchRejectionRepo
        ? this.punchRejectionRepo.find({
            where: { siteCode: In(siteCodes), shiftDate: targetDate },
            order: { createdAt: 'DESC' },
          })
        : Promise.resolve([]),
      this.userRepo.find({ select: ['userId', 'name', 'role'] }),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.userId, u]));
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const nowMs = Date.now();

    return {
      date: targetDate,
      sites: targetSites.map((site) => {
        const siteShifts = shifts.filter((s) => s.siteCode === site.officeId);
        const sitePunches = punches.filter((p) => p.siteCode === site.officeId);
        const siteRejections = rejections.filter((r) => r.siteCode === site.officeId);

        const groupMap = new Map<
          string,
          {
            shift_id: number | null;
            shift_name: string;
            start_time: string | null;
            end_time: string | null;
            ot_enabled: boolean;
            records: any[];
          }
        >();

        for (const s of siteShifts) {
          groupMap.set(String(s.id), {
            shift_id: s.id,
            shift_name: s.name,
            start_time: s.startTime,
            end_time: s.endTime,
            ot_enabled: Boolean(s.otEnabled),
            records: [],
          });
        }

        // Pair IN and OUT per user+shift within the site
        const userShiftPunches = new Map<string, AttendancePunchEntity[]>();
        for (const p of sitePunches) {
          const gKey = p.shiftId != null ? String(p.shiftId) : `LEGACY_${p.shiftType || 'GENERAL'}`;
          const uKey = `${gKey}|${p.userId}`;
          if (!userShiftPunches.has(uKey)) userShiftPunches.set(uKey, []);
          userShiftPunches.get(uKey)!.push(p);
        }

        for (const [uKey, list] of userShiftPunches.entries()) {
          const gKey = uKey.split('|')[0];
          const first = list[0];
          const inPunch = list.find((p) => p.type === PunchType.IN);
          const outPunch = [...list].reverse().find((p) => p.type === PunchType.OUT);
          const shiftEntity = first.shiftId != null ? shiftById.get(first.shiftId) : undefined;

          if (!groupMap.has(gKey)) {
            groupMap.set(gKey, {
              shift_id: first.shiftId ?? null,
              shift_name: first.shiftName || first.shiftType || 'GENERAL',
              start_time: shiftEntity?.startTime ?? null,
              end_time: shiftEntity?.endTime ?? null,
              ot_enabled: Boolean(shiftEntity?.otEnabled),
              records: [],
            });
          }

          const inTime = inPunch?.punchTimeUtc ?? null;
          const outTime = outPunch?.punchTimeUtc ?? null;
          const otMinutes = calculateOtMinutes(shiftEntity, targetDate, inTime, outTime);

          let status = 'IN_PROGRESS';
          if (inTime && outTime) {
            status = 'COMPLETE';
          } else if (inTime && !outTime) {
            if (shiftEntity) {
              const cutoffMs = getShiftBoundsUtcMs(shiftEntity, targetDate).checkoutEndUtcMs;
              status = nowMs > cutoffMs ? 'MISSED_PUNCH' : 'IN_PROGRESS';
            }
          }

          const u = userMap.get(first.userId);
          groupMap.get(gKey)!.records.push({
            user_id: first.userId,
            user_name: u?.name || first.userId,
            role: u?.role || 'EMPLOYEE',
            in_punch_uuid: inPunch?.punchUuid ?? null,
            in_time_utc: inTime ? inTime.toISOString() : null,
            out_time_utc: outTime ? outTime.toISOString() : null,
            location_type: inPunch?.locationType || first.locationType,
            method: inPunch?.method || first.method,
            ot_minutes: otMinutes,
            status,
          });
        }

        return {
          site_code: site.officeId,
          site_name: site.name,
          shifts: Array.from(groupMap.values()),
          rejected_punches: siteRejections.map((r) => ({
            id: r.id,
            punch_uuid: r.punchUuid,
            user_id: r.userId,
            user_name: userMap.get(r.userId)?.name || r.userId,
            shift_id: r.shiftId,
            shift_name: r.shiftName,
            type: r.type,
            method: r.method,
            rejection_code: r.rejectionCode,
            rejection_reason: r.rejectionReason,
            punch_time_utc: r.punchTimeUtc instanceof Date ? r.punchTimeUtc.toISOString() : r.punchTimeUtc,
          })),
        };
      }),
    };
  }
}
