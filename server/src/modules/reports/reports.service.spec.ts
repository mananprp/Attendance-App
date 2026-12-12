import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { ReportsService } from './reports.service';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { AttendancePunchEntity } from '../../database/entities/attendance-punch.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { UserEntity, UserStatus } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { PermissionsService } from '../permissions/permissions.service';
import { SiteSnapshotService } from '../attendance/site-snapshot.service';

describe('ReportsService', () => {
  let service: ReportsService;
  let dayRepo: any;
  let punchRepo: any;
  let officeRepo: any;
  let snapshotRepo: any;
  let userRepo: any;
  let userSiteRepo: any;
  let permissionsService: any;
  let siteSnapshotService: any;
  let dayQb: any;
  let snapQb: any;

  const adminUser = { userId: 'ADMIN1', role: 'ADMIN', siteCode: 'SITE_A' };
  const supervisorUser = { userId: 'SUP1', role: 'SUPERVISOR', siteCode: 'SITE_A' };

  beforeEach(async () => {
    dayQb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([]),
    };
    snapQb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    dayRepo = {
      createQueryBuilder: jest.fn(() => dayQb),
      find: jest.fn().mockResolvedValue([]),
    };
    punchRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    officeRepo = {
      find: jest.fn(async (opts?: any) => {
        if (opts?.where?.createdBy) return [];
        return [
          { officeId: 'SITE_A', name: 'Site A', requiredManpower: 10, isActive: true },
          { officeId: 'SITE_B', name: 'Site B', requiredManpower: 5, isActive: true },
        ];
      }),
    };
    snapshotRepo = {
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(() => snapQb),
    };
    userRepo = {
      find: jest.fn().mockResolvedValue([
        { userId: 'U1', name: 'U1', siteCode: 'SITE_A', status: UserStatus.ACTIVE },
        { userId: 'U2', name: 'U2', siteCode: 'SITE_A', status: UserStatus.ACTIVE },
        { userId: 'U3', name: 'U3', siteCode: 'SITE_B', status: UserStatus.ACTIVE },
      ]),
    };
    userSiteRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    permissionsService = {
      hasPermissions: jest.fn(async (role: string) => role === 'ADMIN' || role === 'SUPER_ADMIN'),
    };
    siteSnapshotService = {
      ensureSnapshotForDate: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getRepositoryToken(AttendanceDayEntity), useValue: dayRepo },
        { provide: getRepositoryToken(AttendancePunchEntity), useValue: punchRepo },
        { provide: getRepositoryToken(OfficeConfigEntity), useValue: officeRepo },
        { provide: getRepositoryToken(SiteDailySnapshotEntity), useValue: snapshotRepo },
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
        { provide: getRepositoryToken(UserSiteEntity), useValue: userSiteRepo },
        { provide: PermissionsService, useValue: permissionsService },
        { provide: SiteSnapshotService, useValue: siteSnapshotService },
        { provide: DataSource, useValue: { options: { type: 'sqlite' } } },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  it('global daily report equals the sum of its site rows and marks missing snapshots estimated', async () => {
    snapshotRepo.find.mockResolvedValue([
      { date: '2026-12-01', siteCode: 'SITE_A', requiredManpower: 10, assignedCount: 2 },
      // SITE_B has no snapshot -> estimated = true
    ]);
    dayQb.getRawMany.mockResolvedValue([
      { siteCode: 'SITE_A', shiftType: 'GENERAL', status: 'COMPLETE', cnt: 2, presentCnt: 2, totalMinutes: 960 },
      { siteCode: 'SITE_B', shiftType: 'EVENING', status: 'MISSED_PUNCH', cnt: 1, presentCnt: 1, totalMinutes: 0 },
    ]);

    const report = await service.getDailyReport(adminUser, { date: '2026-12-01' });
    expect(report.sites).toHaveLength(2);
    expect(report.sites[0]).toMatchObject({
      site_code: 'SITE_A',
      required: 10,
      assigned: 2,
      present: 2,
      complete: 2,
      shortfall: 8,
      total_hours: 16,
      estimated: false,
    });
    expect(report.sites[1]).toMatchObject({
      site_code: 'SITE_B',
      required: 5,
      assigned: 1,
      present: 1,
      missed_punch: 1,
      shortfall: 4,
      estimated: true,
    });
    expect(report.global).toMatchObject({
      site_code: 'ALL',
      required: 15,
      assigned: 3,
      present: 3,
      complete: 2,
      missed_punch: 1,
      absent: 0,
      shortfall: 12,
      total_hours: 16,
      estimated: true,
    });
  });

  it('scopes supervisor reports to accessible sites and blocks unauthorized site_codes', async () => {
    const report = await service.getDailyReport(supervisorUser, { date: '2026-12-01' });
    expect(report.sites.map((s) => s.site_code)).toEqual(['SITE_A']);

    await expect(
      service.getDailyReport(supervisorUser, { date: '2026-12-01', site_codes: 'SITE_B' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects summary ranges exceeding 366 days', async () => {
    await expect(
      service.getSummaryReport(adminUser, { from: '2025-01-01', to: '2026-12-31' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('formats daily report CSV cleanly', async () => {
    const report = await service.getDailyReport(adminUser, { date: '2026-12-01' });
    const csv = service.dailyReportToCsv(report);
    expect(csv).toContain('Date,Site Code,Site Name,Shift,Required,Present');
  });

  it('builds multi-sheet global daily XLSX and single-sheet site XLSX', async () => {
    const globalBuf = await service.buildDailyWorkbook(adminUser, {
      date: '2026-12-01',
    });
    const wbGlobal = new ExcelJS.Workbook();
    await wbGlobal.xlsx.load(globalBuf as any);
    expect(wbGlobal.worksheets.length).toBe(3);
    expect(wbGlobal.worksheets[0].name).toBe('Global Summary');

    const singleBuf = await service.buildDailyWorkbook(adminUser, {
      date: '2026-12-01',
      site_codes: 'SITE_A',
    });
    const wbSingle = new ExcelJS.Workbook();
    await wbSingle.xlsx.load(singleBuf as any);
    expect(wbSingle.worksheets.length).toBe(1);
    expect(wbSingle.worksheets[0].name).toContain('SITE_A');
  });

  it('builds range XLSX with Global Summary, Employee Tally, and Daily Punch Log', async () => {
    const buf = await service.buildRangeWorkbook(adminUser, {
      from: '2026-12-01',
      to: '2026-12-02',
      group_by: 'day',
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    expect(wb.worksheets.length).toBe(3);
    expect(wb.worksheets[0].name).toBe('Global Summary');
    const siteSheetText = wb.worksheets[1]
      .getSheetValues()
      .flat()
      .filter(Boolean)
      .join(' ');
    expect(siteSheetText).toContain('Employee Tally');
    expect(siteSheetText).toContain('Daily Punch Log');
  });
});
