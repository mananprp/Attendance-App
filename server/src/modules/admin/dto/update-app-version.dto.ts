import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class UpdateAppVersionDto {
  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsInt()
  @Min(0)
  latest_version_code?: number;

  @ApiPropertyOptional({ example: '1.0.2' })
  @IsOptional()
  @IsString()
  latest_version_name?: string;

  @ApiPropertyOptional({
    example: 'https://github.com/mananprp/attendance-releases/releases/download/v1.0.2/app-release.apk',
  })
  @IsOptional()
  @IsString()
  apk_download_url?: string | null;

  @ApiPropertyOptional({ example: 'Fixes vehicle trip tracking & adds route map' })
  @IsOptional()
  @IsString()
  release_notes?: string | null;
}
