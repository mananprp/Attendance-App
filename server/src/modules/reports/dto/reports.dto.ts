import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

export class ManpowerDailyQueryDto {
  @ApiPropertyOptional({ example: '2026-12-08', description: 'Target IST date (YYYY-MM-DD). Defaults to today IST.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;

  @ApiPropertyOptional({ example: 'SITE_A,SITE_B', description: 'Comma-separated site codes (optional)' })
  @IsOptional()
  @IsString()
  site_codes?: string;

  @ApiPropertyOptional({ example: 'GENERAL', enum: ['GENERAL', 'EVENING', 'NIGHT'] })
  @IsOptional()
  @IsString()
  shift?: string;

  @ApiPropertyOptional({ example: 'json', enum: ['json', 'csv', 'xlsx'] })
  @IsOptional()
  @IsIn(['json', 'csv', 'xlsx'])
  format?: 'json' | 'csv' | 'xlsx';
}

export class ManpowerRangeQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-08' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ example: 'day', enum: ['day', 'week', 'month'] })
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  group_by?: 'day' | 'week' | 'month';

  @ApiPropertyOptional({ example: 'SITE_A,SITE_B' })
  @IsOptional()
  @IsString()
  site_codes?: string;

  @ApiPropertyOptional({ example: 'json', enum: ['json', 'csv', 'xlsx'] })
  @IsOptional()
  @IsIn(['json', 'csv', 'xlsx'])
  format?: 'json' | 'csv' | 'xlsx';
}

export class ManpowerEmployeesQueryDto extends ManpowerRangeQueryDto {
  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  page?: string;

  @ApiPropertyOptional({ example: '50' })
  @IsOptional()
  @IsString()
  limit?: string;
}

export class ManpowerDailySiteRowDto {
  @ApiProperty({ example: 'SITE_A' })
  site_code: string;

  @ApiProperty({ example: 'Headquarters' })
  site_name: string;

  @ApiProperty({ example: 20, nullable: true })
  required: number | null;

  @ApiProperty({ example: 18 })
  assigned: number;

  @ApiProperty({ example: 16 })
  present: number;

  @ApiProperty({ example: 14 })
  complete: number;

  @ApiProperty({ example: 1 })
  missed_punch: number;

  @ApiProperty({ example: 2 })
  absent: number;

  @ApiProperty({ example: 4 })
  shortfall: number;

  @ApiProperty({ example: 80.0, nullable: true })
  coverage_pct: number | null;

  @ApiProperty({ example: 118.5 })
  total_hours: number;

  @ApiProperty({ example: { GENERAL: 12, EVENING: 3, NIGHT: 1 } })
  present_by_shift: { GENERAL: number; EVENING: number; NIGHT: number };

  @ApiProperty({ example: false })
  estimated: boolean;
}
