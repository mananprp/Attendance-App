import {
  Controller,
  Post,
  Get,
  Patch,
  Param,
  Body,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { EvidenceService } from './evidence.service';
import {
  ConfirmPunchEvidenceDto,
  ConfirmStopPhotoDto,
  PurgeEvidenceDto,
  RequestPunchEvidenceUrlsDto,
  RequestStopPhotoUrlDto,
  UpdateEvidenceSettingsDto,
} from './dto/evidence.dto';

@ApiTags('evidence')
@ApiBearerAuth()
@Controller()
export class EvidenceController {
  constructor(private readonly evidenceService: EvidenceService) {}

  @Post('evidence/punches/:punchId/upload-urls')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get presigned PUT URLs for up to 3 scored punch evidence frames' })
  async requestPunchEvidenceUploadUrls(
    @Param('punchId') punchId: string,
    @Body() dto: RequestPunchEvidenceUrlsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.evidenceService.requestPunchEvidenceUploadUrls(
      user.userId,
      user.role,
      punchId,
      dto.frames,
    );
  }

  @Post('evidence/punches/:punchId/confirm')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Confirm and register uploaded punch evidence frames' })
  async confirmPunchEvidence(
    @Param('punchId') punchId: string,
    @Body() dto: ConfirmPunchEvidenceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.evidenceService.confirmPunchEvidence(
      user.userId,
      user.role,
      punchId,
      dto.frames,
    );
  }

  @Post('tracking/stops/:stopId/photo/upload-url')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('tracking.use')
  @ApiOperation({ summary: 'Get a presigned PUT URL for an optional tracking stop photo' })
  async requestStopPhotoUploadUrl(
    @Param('stopId') stopId: string,
    @Body() dto: RequestStopPhotoUrlDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.evidenceService.requestStopPhotoUploadUrl(
      user.userId,
      stopId,
      dto.size_bytes,
      dto.content_type,
    );
  }

  @Post('tracking/stops/:stopId/photo/confirm')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('tracking.use')
  @ApiOperation({ summary: 'Confirm and register an uploaded tracking stop photo' })
  async confirmStopPhoto(
    @Param('stopId') stopId: string,
    @Body() dto: ConfirmStopPhotoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.evidenceService.confirmStopPhoto(user.userId, stopId, dto.key);
  }

  @Get('admin/punches/audit/:punchId/evidence')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('audit.view')
  @ApiOperation({ summary: 'Get short-lived presigned GET URLs for punch evidence frames' })
  async getPunchEvidenceForAdmin(
    @Param('punchId') punchId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.evidenceService.getPunchEvidenceForAdmin(user.userId, punchId);
  }

  @Get('admin/evidence/settings')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Get evidence and stop photo retention settings' })
  async getRetentionSettings() {
    return this.evidenceService.getRetentionSettings();
  }

  @Patch('admin/evidence/settings')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Update evidence and stop photo retention settings' })
  async updateRetentionSettings(@Body() dto: UpdateEvidenceSettingsDto) {
    return this.evidenceService.updateRetentionSettings(dto);
  }

  @Post('admin/evidence/purge')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Purge expired or all evidence and stop photos (requires confirm: true)' })
  async purgeEvidence(@Body() dto: PurgeEvidenceDto) {
    if (dto.confirm !== true) {
      throw new BadRequestException({
        code: 'CONFIRMATION_REQUIRED',
        message: 'Explicit confirmation (confirm: true) is required to purge evidence.',
      });
    }
    return this.evidenceService.purgeEvidence(dto.mode || 'expired');
  }
}
