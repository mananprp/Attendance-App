import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { AttendancePunchEntity, PunchMethod, PunchType } from '../../database/entities/attendance-punch.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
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

    qb.groupBy('d.siteCode').addGroupBy('d.shiftType').addGroupBy('d.status');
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

    const globalRow: ManpowerDailySiteRowDto = {
      site_code: 'ALL',
      site_name: 'All Sites (Global)',
      required: totalRequired,
      assigned: totalAssigned,
      present: totalPresent,
      complete: totalComplete,
      missed_punch: totalMissed,
      absent: totalAbsent,
      shortfall: totalShortfall,
      coverage_pct:
        totalRequired != null && totalRequired > 0
          ? Number(((totalPresent / totalRequired) * 100).toFixed(1))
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
    };
  }

  dailyReportToCsv(report: Awaited<ReturnType<ReportsService['getDailyReport']>>): string {
    const headers = [
      'Date',
      'Site Code',
      'Site Name',
      'Required',
      'Assigned',
      'Present',
      'Complete',
      'Missed Punch',
      'Absent',
      'Shortfall',
      'Coverage %',
      'Total Hours',
      'General',
      'Evening',
      'Night',
      'Estimated',
    ];
    const rows = [report.global, ...report.sites].map((r) =>
      [
        report.date,
        r.site_code,
        r.site_name,
        r.required ?? '',
        r.assigned,
        r.present,
        r.complete,
        r.missed_punch,
        r.absent,
        r.shortfall,
        r.coverage_pct ?? '',
        r.total_hours,
        r.present_by_shift.GENERAL,
        r.present_by_shift.EVENING,
        r.present_by_shift.NIGHT,
        r.estimated ? 'YES' : 'NO',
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
      this.punchRepo.find({ where: { dateLocal: targetDate } }),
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
}
