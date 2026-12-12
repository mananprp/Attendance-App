import {
  Controller,
  Post,
  Get,
  Param,
  Query,
  Body,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiConsumes,
  ApiQuery,
  ApiBody,
} from '@nestjs/swagger';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { AttendanceService } from './attendance.service';
import { SyncBatchResponseDto } from './dto/sync-batch-response.dto';
import { MonthlyAttendanceResponseDto } from './dto/monthly-attendance-response.dto';
import {
  ProxyEmployeePhotoMetaDto,
  ProxyRosterResponseDto,
  ProxySyncBatchRequestDto,
} from './dto/proxy-attendance.dto';

@ApiTags('attendance')
@Controller('attendance')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(AnyFilesInterceptor())
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Batch upload punch records' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['batch_json'],
      properties: {
        batch_json: {
          type: 'string',
          description: 'JSON stringified array of SyncPunchItem',
        },
        images: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
          description: 'Captured punch frame images',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Batch processed with individual record statuses',
    type: SyncBatchResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid payload format' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async syncPunches(
    @CurrentUser() user: AuthenticatedUser,
    @Body('batch_json') batchJson: string,
    @UploadedFiles() files: Express.Multer.File[],
  ): Promise<SyncBatchResponseDto> {
    return this.attendanceService.syncPunches(user.userId, batchJson, files || []);
  }

  @Get()
  @ApiOperation({ summary: 'Fetch monthly attendance history' })
  @ApiQuery({
    name: 'month',
    required: true,
    description: 'Target month in format YYYY-MM',
    example: '2026-09',
  })
  @ApiResponse({
    status: 200,
    description: 'Monthly attendance records',
    type: MonthlyAttendanceResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid month format' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getMonthlyAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Query('month') month: string,
  ): Promise<MonthlyAttendanceResponseDto> {
    return this.attendanceService.getMonthlyAttendance(user.userId, month);
  }

  @Get('shifts/today')
  @ApiOperation({ summary: "Get today's active shifts for a site with required, filled, and remaining counts" })
  @ApiQuery({ name: 'site_code', required: true, example: 'DEFAULT_OFFICE' })
  async getTodaySiteShifts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('site_code') siteCode: string,
  ) {
    return this.attendanceService.getTodaySiteShifts(user, siteCode);
  }

  @Get('proxy/roster')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('attendance.mark_others')
  @ApiOperation({ summary: 'Get active employee roster and today status for supervisor proxy marking' })
  @ApiQuery({ name: 'site_code', required: true, example: 'DEFAULT_OFFICE' })
  @ApiResponse({ status: 200, type: ProxyRosterResponseDto })
  async getProxyRoster(
    @CurrentUser() user: AuthenticatedUser,
    @Query('site_code') siteCode: string,
  ): Promise<ProxyRosterResponseDto> {
    return this.attendanceService.getProxyRoster(user, siteCode);
  }

  @Get('proxy/employees/:userId/photo')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('attendance.mark_others')
  @ApiOperation({ summary: 'Get target employee active photo metadata for proxy verification' })
  @ApiResponse({ status: 200, type: ProxyEmployeePhotoMetaDto })
  async getProxyEmployeePhotoMeta(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
  ): Promise<ProxyEmployeePhotoMetaDto> {
    return this.attendanceService.getProxyEmployeePhotoMeta(user, userId);
  }

  @Get('proxy/employees/:userId/photo/file')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('attendance.mark_others')
  @ApiOperation({ summary: 'Download target employee active photo bytes for proxy verification' })
  async getProxyEmployeePhotoFile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const photo = await this.attendanceService.getProxyEmployeePhotoFile(user, userId);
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

  @Post('proxy/sync')
  @UseGuards(PermissionsGuard)
  @RequirePermissions('attendance.mark_others')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Batch upload supervisor-marked proxy attendance punches' })
  @ApiResponse({ status: 200, type: SyncBatchResponseDto })
  async syncProxyPunches(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ProxySyncBatchRequestDto,
  ): Promise<SyncBatchResponseDto> {
    return this.attendanceService.syncProxyPunches(user, dto.items);
  }
}
