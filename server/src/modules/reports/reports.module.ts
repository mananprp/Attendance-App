import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { AttendancePunchEntity } from '../../database/entities/attendance-punch.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { SiteDailySnapshotEntity } from '../../database/entities/site-daily-snapshot.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { PunchRejectionEntity } from '../../database/entities/punch-rejection.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { AttendanceModule } from '../attendance/attendance.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AttendanceDayEntity,
      AttendancePunchEntity,
      OfficeConfigEntity,
      SiteDailySnapshotEntity,
      UserEntity,
      UserSiteEntity,
      SiteSupervisorEntity,
      SiteShiftEntity,
      ShiftManpowerEntity,
      PunchRejectionEntity,
      RoleEntity,
    ]),
    AttendanceModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
