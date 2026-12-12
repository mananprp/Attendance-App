import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { CreateShiftDto } from './dto/create-shift.dto';
import { UpdateShiftDto } from './dto/update-shift.dto';
import { UpsertManpowerDto } from './dto/upsert-manpower.dto';
import { ShiftsService } from './shifts.service';

@ApiTags('shifts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('admin')
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

  @Get('shifts')
  @RequirePermissions('shifts.manage')
  @ApiOperation({ summary: 'List shifts for accessible sites' })
  async listShifts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('site_code') siteCode?: string,
    @Query('include_inactive') includeInactive?: string,
  ) {
    return this.shiftsService.listShifts(user, siteCode, includeInactive === 'true');
  }

  @Post('shifts')
  @RequirePermissions('shifts.manage')
  @ApiOperation({ summary: 'Create a shift for a site' })
  async createShift(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateShiftDto,
  ) {
    return this.shiftsService.createShift(user, dto);
  }

  @Patch('shifts/:id')
  @RequirePermissions('shifts.manage')
  @ApiOperation({ summary: 'Update a site shift' })
  async updateShift(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateShiftDto,
  ) {
    return this.shiftsService.updateShift(user, id, dto);
  }

  @Patch('shifts/:id/deactivate')
  @RequirePermissions('shifts.manage')
  @ApiOperation({ summary: 'Deactivate a site shift' })
  async deactivateShift(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.shiftsService.setShiftActive(user, id, false);
  }

  @Patch('shifts/:id/activate')
  @RequirePermissions('shifts.manage')
  @ApiOperation({ summary: 'Reactivate a site shift' })
  async activateShift(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.shiftsService.setShiftActive(user, id, true);
  }

  @Get('manpower/sites')
  @RequirePermissions('manpower.manage')
  @ApiOperation({ summary: 'List accessible active sites for manpower management' })
  async listManpowerSites(@CurrentUser() user: AuthenticatedUser) {
    return this.shiftsService.listAccessibleSites(user);
  }

  @Get('manpower')
  @RequirePermissions('manpower.manage')
  @ApiOperation({ summary: 'Get effective shift manpower for a site and date' })
  async getManpower(
    @CurrentUser() user: AuthenticatedUser,
    @Query('site_code') siteCode: string,
    @Query('date') date?: string,
  ) {
    return this.shiftsService.getManpower(user, siteCode, date);
  }

  @Put('manpower')
  @RequirePermissions('manpower.manage')
  @ApiOperation({ summary: 'Save shift manpower figures for a site from an effective date' })
  async upsertManpower(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertManpowerDto,
  ) {
    return this.shiftsService.upsertManpower(user, dto);
  }

  @Get('manpower/history')
  @RequirePermissions('manpower.manage')
  @ApiOperation({ summary: 'View shift manpower change history for a site' })
  async getManpowerHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('site_code') siteCode: string,
    @Query('shift_id') shiftId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.shiftsService.getManpowerHistory(
      user,
      siteCode,
      shiftId ? parseInt(shiftId, 10) : undefined,
      limit ? parseInt(limit, 10) : 100,
    );
  }
}
