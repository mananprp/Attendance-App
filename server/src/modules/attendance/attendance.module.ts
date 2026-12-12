import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendancePunchEntity } from '../../database/entities/attendance-punch.entity';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { SyncBatchEntity } from '../../database/entities/sync-batch.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { PunchRejectionEntity } from '../../database/entities/punch-rejection.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { EvidenceAccessLogEntity } from '../../database/entities/evidence-access-log.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { SiteSnapshotService } from './site-snapshot.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AttendancePunchEntity,
      AttendanceDayEntity,
      SyncBatchEntity,
      UserPhotoEntity,
      OfficeConfigEntity,
      UserEntity,
      UserSiteEntity,
      SiteSupervisorEntity,
      SiteShiftEntity,
      ShiftManpowerEntity,
      PunchRejectionEntity,
      RoleEntity,
      EvidenceAccessLogEntity,
      SiteDailySnapshotEntity,
      AppSettingEntity,
    ]),
  ],
  controllers: [AttendanceController],
  providers: [AttendanceService, SiteSnapshotService],
  exports: [AttendanceService, SiteSnapshotService],
})
export class AttendanceModule {}
