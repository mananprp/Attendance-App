import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { UserRole } from '../../database/entities/user.entity';
import { AdminService } from './admin.service';
import { AdminUserDto } from './dto/admin-user.dto';
import { AdminSiteDto } from './dto/admin-site.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { CreateSiteDto } from './dto/create-site.dto';
import { UpdateSiteDto } from './dto/update-site.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateUserSiteDto } from './dto/update-user-site.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { UpdateUserPasswordDto } from './dto/update-user-password.dto';
import { AdminPunchDto } from './dto/admin-punch.dto';
import { AdminPunchFilterDto } from './dto/admin-punch-filter.dto';
import { AdminDailyAttendanceDto } from './dto/admin-daily-attendance.dto';
import { AdminAuditFilterDto } from './dto/admin-audit-filter.dto';
import { AdminAuditPunchesResponseDto } from './dto/admin-audit-punch.dto';
import { UpdateAppVersionDto } from './dto/update-app-version.dto';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('sites')
  @ApiOperation({ summary: 'List all configured office sites' })
  @ApiResponse({ status: 200, type: [AdminSiteDto] })
  async getSites(@CurrentUser() user: AuthenticatedUser): Promise<AdminSiteDto[]> {
    return this.adminService.getSites(user);
  }

  @Post('sites')
  @ApiOperation({ summary: 'Create a new office site location' })
  @ApiResponse({ status: 201, type: AdminSiteDto })
  async createSite(
    @Body() dto: CreateSiteDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminSiteDto> {
    return this.adminService.createSite(dto, user);
  }

  @Patch('sites/:officeId')
  @ApiOperation({ summary: 'Update an existing office site location' })
  @ApiResponse({ status: 200, type: AdminSiteDto })
  async updateSite(
    @Param('officeId') officeId: string,
    @Body() dto: UpdateSiteDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminSiteDto> {
    return this.adminService.updateSite(officeId, dto, user);
  }

  @Patch('sites/:officeId/deactivate')
  @ApiOperation({ summary: 'Deactivate an office site (blocked if employees assigned)' })
  @ApiResponse({ status: 200, description: 'Site deactivated successfully' })
  @ApiResponse({ status: 409, description: 'Conflict: Employees currently assigned' })
  async deactivateSite(
    @Param('officeId') officeId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ success: boolean; message: string }> {
    return this.adminService.deactivateSite(officeId, user);
  }

  @Patch('sites/:officeId/activate')
  @ApiOperation({ summary: 'Re-activate a deactivated office site' })
  @ApiResponse({ status: 200, description: 'Site activated successfully' })
  async activateSite(
    @Param('officeId') officeId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ success: boolean; message: string }> {
    return this.adminService.activateSite(officeId, user);
  }

  @Get('users')
  @ApiOperation({ summary: 'List all users with their roles and assigned sites' })
  @ApiResponse({ status: 200, type: [AdminUserDto] })
  async getUsers(@CurrentUser() user: AuthenticatedUser): Promise<AdminUserDto[]> {
    return this.adminService.getUsers(user);
  }

  @Post('users')
  @ApiOperation({ summary: 'Create a new user account' })
  @ApiResponse({ status: 201, type: AdminUserDto })
  async createUser(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    return this.adminService.createUser(dto, user);
  }

  @Patch('users/:userId')
  @ApiOperation({ summary: 'Update user name, role, and/or assigned sites' })
  @ApiResponse({ status: 200, type: AdminUserDto })
  async updateUser(
    @Param('userId') userId: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    return this.adminService.updateUser(userId, dto, user);
  }

  @Patch('users/:userId/site')
  @ApiOperation({ summary: 'Update assigned site for a user' })
  @ApiResponse({ status: 200, type: AdminUserDto })
  async updateUserSite(
    @Param('userId') userId: string,
    @Body() dto: UpdateUserSiteDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    return this.adminService.updateUserSite(userId, dto.site_code, dto.site_codes, user);
  }

  @Patch('users/:userId/role')
  @ApiOperation({ summary: 'Update role (ADMIN/SUPERVISOR/EMPLOYEE) for a user' })
  @ApiResponse({ status: 200, type: AdminUserDto })
  async updateUserRole(
    @Param('userId') userId: string,
    @Body() dto: UpdateUserRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    return this.adminService.updateUserRole(userId, dto.role, user);
  }

  @Patch('users/:userId/password')
  @ApiOperation({ summary: 'Update password for a user' })
  @ApiResponse({ status: 200, type: AdminUserDto })
  async updateUserPassword(
    @Param('userId') userId: string,
    @Body() dto: UpdateUserPasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserDto> {
    return this.adminService.updateUserPassword(userId, dto.password, user);
  }

  @Delete('users/:userId')
  @ApiOperation({ summary: 'Delete a user account' })
  @ApiResponse({ status: 200, description: 'User deleted successfully' })
  async deleteUser(
    @Param('userId') userId: string,
    @CurrentUser() adminUser: AuthenticatedUser,
  ): Promise<{ success: boolean; message: string }> {
    return this.adminService.deleteUser(userId, adminUser?.userId, adminUser);
  }

  @Get('attendance')
  @ApiOperation({ summary: 'List consolidated daily attendance (1 row per user per day with In, Out, Shift, Status)' })
  @ApiResponse({ status: 200, type: [AdminDailyAttendanceDto] })
  async getAttendance(
    @Query() filter: AdminPunchFilterDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminDailyAttendanceDto[]> {
    return this.adminService.getAllAttendance(filter, user);
  }

  @Get('attendance/export')
  @ApiOperation({ summary: 'Export consolidated daily attendance to CSV with optional user/date/site filtering' })
  async exportAttendanceCsv(
    @Query() filter: AdminPunchFilterDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.adminService.exportAttendanceCsv(filter, user);
    const timestamp = new Date().toISOString().slice(0, 10);
    const userSuffix = filter.user_id && filter.user_id.trim() ? `_${filter.user_id.trim()}` : '';
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance${userSuffix}_${timestamp}.csv"`,
    );
    res.send(csv);
  }

  @Get('punches')
  @ApiOperation({ summary: 'List all punches with optional filtering by date range, user, site' })
  @ApiResponse({ status: 200, type: [AdminPunchDto] })
  async getPunches(
    @Query() filter: AdminPunchFilterDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminPunchDto[]> {
    return this.adminService.getAllPunches(filter, user);
  }

  @Get('punches/export')
  @ApiOperation({ summary: 'Export punches to CSV with optional filtering' })
  async exportPunchesCsv(
    @Query() filter: AdminPunchFilterDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.adminService.exportPunchesCsv(filter, user);
    const timestamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance_punches_${timestamp}.csv"`,
    );
    res.send(csv);
  }

  @Get('punches/flagged')
  @ApiOperation({ summary: 'List flagged punches for audit/review with optional date filtering (Admin only)' })
  async getFlaggedPunches(
    @Query('date') date?: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    if (user?.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only administrators can access the audit trail.',
      });
    }
    return this.adminService.getFlaggedPunches(date, user);
  }

  @Get('punches/audit')
  @ApiOperation({ summary: 'List all punches with full face-match audit evidence (Admin only)' })
  async getAuditPunches(
    @Query() filter: AdminAuditFilterDto,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<AdminAuditPunchesResponseDto> {
    if (user?.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only administrators can access the audit trail.',
      });
    }
    return this.adminService.getAuditPunches(filter, user);
  }

  @Get('punches/audit/export')
  @ApiOperation({ summary: 'Export audit punches with face-match evidence as CSV (Admin only)' })
  async exportAuditPunchesCsv(
    @Query() filter: AdminAuditFilterDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    if (user?.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only administrators can access the audit trail.',
      });
    }
    const csv = await this.adminService.exportAuditPunchesCsv(filter, user);
    const timestamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance_audit_${timestamp}.csv"`,
    );
    res.send(csv);
  }
  @Post('users/:userId/photo/reset')
  @ApiOperation({ summary: 'Reset profile photo for a user' })
  @ApiResponse({ status: 200, description: 'Photo reset successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async resetUserPhoto(
    @Param('userId') userId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ success: boolean; message: string }> {
    return this.adminService.resetUserPhoto(userId, user);
  }

  @Get('users/:userId/photo')
  @ApiOperation({ summary: 'Get active profile photo file for a user' })
  @ApiResponse({ status: 200, description: 'Active photo file bytes' })
  @ApiResponse({ status: 304, description: 'Photo not modified' })
  @ApiResponse({ status: 404, description: 'No active photo found' })
  async getUserPhoto(
    @Param('userId') userId: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const photo = await this.adminService.getUserPhotoFile(userId);
    const etag = `"${photo.hash}"`;
    const clientEtag = req.headers['if-none-match'];

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');

    if (clientEtag && (clientEtag === etag || clientEtag === photo.hash)) {
      res.status(304).send();
      return;
    }

    res.setHeader('Content-Type', photo.mimeType);
    res.status(200).send(photo.data);
  }

  @Get('app-version')
  @ApiOperation({ summary: 'Get configured Android app release metadata (Admin only)' })
  async getAppVersionConfig(@CurrentUser() user: AuthenticatedUser) {
    if (user?.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only administrators can manage app release settings.',
      });
    }
    return this.adminService.getAppVersionConfig();
  }

  @Patch('app-version')
  @ApiOperation({ summary: 'Update Android app release metadata (Admin only)' })
  async updateAppVersionConfig(
    @Body() dto: UpdateAppVersionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (user?.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only administrators can manage app release settings.',
      });
    }
    return this.adminService.updateAppVersionConfig(dto);
  }
}
