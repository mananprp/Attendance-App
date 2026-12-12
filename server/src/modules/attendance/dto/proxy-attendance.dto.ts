import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { SyncPunchItemDto } from './sync-punch-item.dto';

export class ProxyRosterEmployeeDto {
  @ApiProperty({ example: 'EMP1002' })
  user_id: string;

  @ApiProperty({ example: 'Rahul Sharma' })
  display_name: string;

  @ApiProperty({ example: true })
  has_photo: boolean;

  @ApiPropertyOptional({ example: 'abc123...', nullable: true })
  photo_hash: string | null;

  @ApiPropertyOptional({ example: 2, nullable: true })
  photo_version: number | null;

  @ApiPropertyOptional({ example: '2026-12-08T03:45:00.000Z', nullable: true })
  in_time: string | null;

  @ApiPropertyOptional({ example: null, nullable: true })
  out_time: string | null;

  @ApiPropertyOptional({ example: '550e8400-e29b-41d4-a716-446655440000', nullable: true })
  in_punch_uuid?: string | null;
}

export class ProxyRosterResponseDto {
  @ApiProperty({ example: 'DEFAULT_OFFICE' })
  site_code: string;

  @ApiProperty({ example: '2026-12-08' })
  date_local: string;

  @ApiProperty({ type: [ProxyRosterEmployeeDto] })
  employees: ProxyRosterEmployeeDto[];
}

export class ProxyEmployeePhotoMetaDto {
  @ApiProperty({ example: 'EMP1002' })
  user_id: string;

  @ApiProperty({ example: true })
  has_photo: boolean;

  @ApiPropertyOptional({ example: 2, nullable: true })
  photo_version: number | null;

  @ApiPropertyOptional({ example: 'abc123...', nullable: true })
  photo_hash: string | null;
}

export class ProxySyncPunchItemDto extends SyncPunchItemDto {
  @ApiProperty({ example: 'EMP1002' })
  @IsString()
  @IsNotEmpty()
  target_user_id: string;

  @ApiProperty({ example: 'DEFAULT_OFFICE' })
  @IsString()
  @IsNotEmpty()
  site_code: string;

  @ApiProperty({ example: 28.61394 })
  @IsNumber()
  marker_latitude: number;

  @ApiProperty({ example: 77.209025 })
  @IsNumber()
  marker_longitude: number;

  @ApiPropertyOptional({ example: 12.4 })
  @IsNumber()
  @IsOptional()
  marker_distance_m?: number;
}

export class ProxySyncBatchRequestDto {
  @ApiProperty({ type: [ProxySyncPunchItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProxySyncPunchItemDto)
  items: ProxySyncPunchItemDto[];
}
