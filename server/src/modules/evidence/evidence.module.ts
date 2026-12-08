import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendancePunchEntity } from '../../database/entities/attendance-punch.entity';
import { PunchEvidenceEntity } from '../../database/entities/punch-evidence.entity';
import { TrackingStopEntity } from '../../database/entities/tracking-stop.entity';
import { AppSettingEntity } from '../../database/entities/app-setting.entity';
import { EvidenceAccessLogEntity } from '../../database/entities/evidence-access-log.entity';
import { EvidenceController } from './evidence.controller';
import { EvidenceService } from './evidence.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AttendancePunchEntity,
      PunchEvidenceEntity,
      TrackingStopEntity,
      AppSettingEntity,
      EvidenceAccessLogEntity,
    ]),
  ],
  controllers: [EvidenceController],
  providers: [EvidenceService],
  exports: [EvidenceService],
})
export class EvidenceModule {}
