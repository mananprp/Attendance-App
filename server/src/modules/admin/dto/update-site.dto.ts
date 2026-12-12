import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsNumber, IsOptional, IsInt, Min, Max, Matches, IsArray, ArrayMaxSize } from 'class-validator';

export class UpdateSiteDto {
  @ApiPropertyOptional({ example: 'SITE_NOIDA_01', description: 'New site code (Admins and Super Admins only)' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{2,64}$/, { message: 'office_id must be 2-64 alphanumeric characters, underscores, or hyphens' })
  office_id?: string;

  @ApiPropertyOptional({ example: 'Noida Branch (Renamed)', description: 'Display name of the office site' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: 28.535516, description: 'Latitude coordinate of the site' })
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional({ example: 77.391026, description: 'Longitude coordinate of the site' })
  @IsOptional()
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional({ example: 80, description: 'Geofence radius in meters' })
  @IsOptional()
  @IsNumber()
  @Min(10)
  @Max(10000)
  radius_m?: number;

  @ApiPropertyOptional({ example: 'Asia/Kolkata', description: 'Timezone of the site' })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional({ example: 0.46, description: 'Match threshold for face verification' })
  @IsOptional()
  @IsNumber()
  match_threshold?: number;

  @ApiPropertyOptional({ example: 15, description: 'Required manpower headcount for this site' })
  @IsOptional()
  @IsInt()
  @Min(0)
  required_manpower?: number | null;

  @ApiPropertyOptional({ example: ['EMP1002'], description: 'Supervisor user IDs (at most 2)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsString({ each: true })
  supervisor_ids?: string[];
}
