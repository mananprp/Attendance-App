import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsNumber, IsOptional, IsInt, Min, Max, IsArray, ArrayMaxSize } from 'class-validator';

export class CreateSiteDto {
  @ApiPropertyOptional({ example: 'REMOTE_SITE_02', description: 'Unique identifier / code for the office site (auto-generated if omitted)' })
  @IsString()
  @IsOptional()
  office_id?: string;

  @ApiProperty({ example: 'Noida Branch', description: 'Display name of the office site' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 28.535516, description: 'Latitude coordinate of the site' })
  @IsNumber()
  @IsNotEmpty()
  latitude: number;

  @ApiProperty({ example: 77.391026, description: 'Longitude coordinate of the site' })
  @IsNumber()
  @IsNotEmpty()
  longitude: number;

  @ApiPropertyOptional({ example: 100, description: 'Geofence radius in meters', default: 100 })
  @IsOptional()
  @IsNumber()
  @Min(10)
  @Max(10000)
  radius_m?: number;

  @ApiPropertyOptional({ example: 'Asia/Kolkata', description: 'Timezone of the site', default: 'Asia/Kolkata' })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional({ example: 0.46, description: 'Match threshold for face verification', default: 0.46 })
  @IsOptional()
  @IsNumber()
  match_threshold?: number;

  @ApiPropertyOptional({ example: 15, description: 'Required manpower headcount for this site' })
  @IsOptional()
  @IsInt()
  @Min(0)
  required_manpower?: number;

  @ApiPropertyOptional({ example: ['EMP1002'], description: 'Supervisor user IDs (at most 2)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsString({ each: true })
  supervisor_ids?: string[];
}
