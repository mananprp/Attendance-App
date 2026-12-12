import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from '../../database/entities/user.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { AttendancePunchEntity } from '../../database/entities/attendance-punch.entity';
import { AttendanceDayEntity } from '../../database/entities/attendance-day.entity';
import { UserPhotoEntity } from '../../database/entities/user-photo.entity';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      UserSiteEntity,
      OfficeConfigEntity,
      AttendancePunchEntity,
      AttendanceDayEntity,
      UserPhotoEntity,
      AppSettingEntity,
      SiteSupervisorEntity,
      SiteShiftEntity,
    ]),
  ],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
