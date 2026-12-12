import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { ReportsService } from './reports.service';
import {
  ManpowerDailyQueryDto,
  ManpowerEmployeesQueryDto,
  ManpowerRangeQueryDto,
} from './dto/reports.dto';

@ApiTags('reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('reports.view')
@Controller('admin/reports/manpower')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('daily')
  @ApiOperation({
    summary:
      'Daily manpower report per site and global total (Present = has IN, Complete = IN+OUT, Absent = Assigned - Present, Shortfall = max(0, Required - Present))',
  })
  async getDailyReport(
    @Query() query: ManpowerDailyQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'xlsx') {
      const buf = await this.reportsService.buildDailyWorkbook(user, query);
      const scope = query.site_codes ? query.site_codes.replace(/[^A-Za-z0-9_-]/g, '_') : 'global';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="manpower_daily_${scope}_${query.date || 'today'}.xlsx"`,
      );
      res.send(buf);
      return;
    }
    const report = await this.reportsService.getDailyReport(user, query);
    if (query.format === 'csv') {
      const csv = this.reportsService.dailyReportToCsv(report);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="manpower_daily_${report.date}.csv"`,
      );
      res.send(csv);
      return;
    }
    return report;
  }

  @Get('daily/:siteCode/employees')
  @ApiOperation({ summary: 'Employee attendance breakdown for a single site and date' })
  async getDailySiteEmployees(
    @Param('siteCode') siteCode: string,
    @Query('date') date: string | undefined,
    @Query('format') format: 'json' | 'csv' | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.reportsService.getDailySiteEmployees(user, siteCode, date);
    if (format === 'csv') {
      const csv = this.reportsService.dailySiteEmployeesToCsv(data);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="manpower_${siteCode}_${data.date}.csv"`,
      );
      res.send(csv);
      return;
    }
    return data;
  }

  @Get('summary')
  @ApiOperation({
    summary:
      'Manpower summary over a date range (max 366 days, weeks start Monday) grouped by day, week, or month',
  })
  async getSummaryReport(
    @Query() query: ManpowerRangeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'xlsx') {
      const buf = await this.reportsService.buildRangeWorkbook(user, query);
      const scope = query.site_codes ? query.site_codes.replace(/[^A-Za-z0-9_-]/g, '_') : 'global';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="manpower_range_${scope}_${query.from || 'from'}_${query.to || 'to'}.xlsx"`,
      );
      res.send(buf);
      return;
    }
    const report = await this.reportsService.getSummaryReport(user, query);
    if (query.format === 'csv') {
      const csv = this.reportsService.summaryReportToCsv(report);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="manpower_summary_${report.from}_${report.to}.csv"`,
      );
      res.send(csv);
      return;
    }
    return report;
  }

  @Get('employees')
  @ApiOperation({
    summary: 'Paginated employee attendance rollup over a date range (max 366 days)',
  })
  async getEmployeesReport(
    @Query() query: ManpowerEmployeesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const report = await this.reportsService.getEmployeesReport(user, query);
    if (query.format === 'csv') {
      const csv = this.reportsService.employeesReportToCsv(report);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="manpower_employees_${report.from}_${report.to}.csv"`,
      );
      res.send(csv);
      return;
    }
    return report;
  }

  @Get('shortage')
  @ApiOperation({ summary: 'Shift-wise manpower shortage report with GREEN/YELLOW/RED/UPCOMING flags' })
  async getShortageReport(
    @Query('date') date: string | undefined,
    @Query('site_codes') siteCodes: string | undefined,
    @Query('format') format: 'json' | 'csv' | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const report = await this.reportsService.getShortageReport(user, date, siteCodes);
    if (format === 'csv') {
      const csv = this.reportsService.shortageReportToCsv(report);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="shortage_report_${report.date}.csv"`,
      );
      res.send(csv);
      return;
    }
    return report;
  }

  @Get('today-by-shift')
  @ApiOperation({ summary: "Today's attendance for accessible sites grouped by shift, including rejections and OT" })
  async getTodayByShift(
    @Query('date') date: string | undefined,
    @Query('site_codes') siteCodes: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.getTodayByShift(user, date, siteCodes);
  }
}
