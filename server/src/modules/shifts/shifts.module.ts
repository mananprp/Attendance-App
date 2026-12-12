import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OfficeConfigEntity } from '../../database/entities/office-config.entity';
import { ShiftManpowerEntity } from '../../database/entities/shift-manpower.entity';
import { SiteShiftEntity } from '../../database/entities/site-shift.entity';
import { SiteSupervisorEntity } from '../../database/entities/site-supervisor.entity';
import { UserSiteEntity } from '../../database/entities/user-site.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SiteShiftEntity,
      ShiftManpowerEntity,
      OfficeConfigEntity,
      UserSiteEntity,
      SiteSupervisorEntity,
      UserEntity,
    ]),
  ],
  controllers: [ShiftsController],
  providers: [ShiftsService],
  exports: [ShiftsService],
})
export class ShiftsModule {}
