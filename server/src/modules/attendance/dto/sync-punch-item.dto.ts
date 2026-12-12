import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsUUID,
  Matches,
} from 'class-validator';
import { PunchType, TimeSource, LocationType } from '../../../database/entities/attendance-punch.entity';

export class SyncPunchItemDto {
  @ApiProperty({ example: 'OFFICE', enum: ['OFFICE', 'NEW_LOCATION'], required: false })
  @IsEnum(LocationType)
  @IsOptional()
  location_type?: LocationType;

  @ApiProperty({ example: 'GENERAL', enum: ['GENERAL', 'EVENING', 'NIGHT'], required: false })
  @IsString()
  @IsOptional()
  shift_type?: string;

  @ApiProperty({ example: 1, required: false, nullable: true })
  @IsNumber()
  @IsOptional()
  shift_id?: number | null;

  @ApiProperty({ example: 'DEFAULT_OFFICE', required: false, nullable: true })
  @IsString()
  @IsOptional()
  site_code?: string | null;
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsUUID()
  @IsNotEmpty()
  punch_uuid: string;

  @ApiProperty({ example: 'EMP1001' })
  @IsString()
  @IsNotEmpty()
  user_id: string;

  @ApiProperty({ example: '2026-09-30' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date_local: string;

  @ApiProperty({ example: 'IN', enum: ['IN', 'OUT'] })
  @IsEnum(PunchType)
  type: PunchType;

  @ApiProperty({ example: '2026-09-30T03:45:00.000Z' })
  @IsString()
  @IsNotEmpty()
  punch_time_utc: string;

  @ApiProperty({ example: 'NTP', enum: ['NTP', 'DEVICE'] })
  @IsEnum(TimeSource)
  time_source: TimeSource;

  @ApiProperty({ example: false })
  @IsBoolean()
  time_unverified: boolean;

  @ApiProperty({ example: 28.61394 })
  @IsNumber()
  latitude: number;

  @ApiProperty({ example: 77.209025 })
  @IsNumber()
  longitude: number;

  @ApiProperty({ example: 12.4 })
  @IsNumber()
  distance_m: number;

  @ApiProperty({ example: 0.8842 })
  @IsNumber()
  match_score: number;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000.jpg', required: false, nullable: true })
  @IsString()
  @IsOptional()
  image_file_name?: string | null;

  @ApiProperty({ example: 'EMP1001', required: false, nullable: true })
  @IsString()
  @IsOptional()
  ref_user_id?: string | null;

  @ApiProperty({ example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', required: false, nullable: true })
  @IsString()
  @IsOptional()
  ref_photo_hash?: string | null;

  @ApiProperty({ example: 1, required: false, nullable: true })
  @IsNumber()
  @IsOptional()
  ref_photo_version?: number | null;

  @ApiProperty({ example: '0.61,0.58,0.44', required: false, nullable: true })
  @IsString()
  @IsOptional()
  frame_scores?: string | null;

  @ApiProperty({ example: 0.612, required: false, nullable: true })
  @IsNumber()
  @IsOptional()
  match_score_raw?: number | null;

  @ApiProperty({ example: '1.0.0', required: false, nullable: true })
  @IsString()
  @IsOptional()
  app_version?: string | null;
}
