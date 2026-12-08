import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class AdminAuditFilterDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsString()
  from_date?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsString()
  to_date?: string;

  @ApiPropertyOptional({ example: 'EMP001' })
  @IsOptional()
  @IsString()
  user_id?: string;

  @ApiPropertyOptional({ example: 'john' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ example: 'DEFAULT_OFFICE' })
  @IsOptional()
  @IsString()
  site_code?: string;

  @ApiPropertyOptional({ example: 'IN', enum: ['IN', 'OUT'] })
  @IsOptional()
  @IsString()
  type?: string;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  flagged_only?: string | boolean;

  @ApiPropertyOptional({ example: 'SUPERVISOR', enum: ['SELF', 'SUPERVISOR'] })
  @IsOptional()
  @IsString()
  method?: string;

  @ApiPropertyOptional({ example: 'PROXY_PUNCH' })
  @IsOptional()
  @IsString()
  flag?: string;

  @ApiPropertyOptional({ example: 0.35 })
  @IsOptional()
  min_raw?: string | number;

  @ApiPropertyOptional({ example: 0.95 })
  @IsOptional()
  max_raw?: string | number;

  @ApiPropertyOptional({ example: 200, default: 200 })
  @IsOptional()
  limit?: string | number;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  offset?: string | number;
}
