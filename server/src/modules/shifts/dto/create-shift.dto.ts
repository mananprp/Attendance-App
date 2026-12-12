import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class CreateShiftDto {
  @ApiPropertyOptional({ example: 'GLOBAL', default: 'GLOBAL' })
  @IsOptional()
  @IsString()
  site_code?: string;

  @ApiProperty({ example: 'A' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: '06:00', description: 'HH:mm in 24-hour format' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'start_time must be HH:mm (00:00–23:59)' })
  start_time: string;

  @ApiProperty({ example: '14:00', description: 'HH:mm in 24-hour format' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'end_time must be HH:mm (00:00–23:59)' })
  end_time: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  crosses_midnight?: boolean;

  @ApiProperty({ example: 480 })
  @IsInt()
  @Min(1)
  @Max(1440)
  duty_minutes: number;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  ot_enabled?: boolean;

  @ApiPropertyOptional({ example: 480, default: 480 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  ot_after_minutes?: number;

  @ApiPropertyOptional({ example: 60, default: 60 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  early_entry_minutes?: number;

  @ApiPropertyOptional({ example: 120, default: 120 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  late_entry_minutes?: number;

  @ApiPropertyOptional({ example: 360, default: 360 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  checkout_grace_minutes?: number;
}
