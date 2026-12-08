import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
  ArrayMinSize,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';

export class EvidenceUploadFrameRequestDto {
  @ApiProperty({ example: 1, enum: [1, 2, 3] })
  @IsInt()
  @Min(1)
  @Max(3)
  frame_index: number;

  @ApiProperty({ example: 84210, description: 'File size in bytes (max 307200)' })
  @IsInt()
  @Min(1)
  @Max(307200)
  size_bytes: number;

  @ApiPropertyOptional({ example: 'image/jpeg', default: 'image/jpeg' })
  @IsString()
  @IsOptional()
  content_type?: string;
}

export class RequestPunchEvidenceUrlsDto {
  @ApiProperty({ type: [EvidenceUploadFrameRequestDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => EvidenceUploadFrameRequestDto)
  frames: EvidenceUploadFrameRequestDto[];
}

export class ConfirmEvidenceFrameDto {
  @ApiProperty({ example: 1, enum: [1, 2, 3] })
  @IsInt()
  @Min(1)
  @Max(3)
  frame_index: number;

  @ApiProperty({ example: 'punch-evidence/2026/12/uuid/frame-1.jpg' })
  @IsString()
  key: string;

  @ApiPropertyOptional({ example: 0.628, nullable: true })
  @IsNumber()
  @IsOptional()
  frame_score?: number | null;
}

export class ConfirmPunchEvidenceDto {
  @ApiProperty({ type: [ConfirmEvidenceFrameDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => ConfirmEvidenceFrameDto)
  frames: ConfirmEvidenceFrameDto[];
}

export class RequestStopPhotoUrlDto {
  @ApiProperty({ example: 245000, description: 'File size in bytes (max 1572864)' })
  @IsInt()
  @Min(1)
  @Max(1572864)
  size_bytes: number;

  @ApiPropertyOptional({ example: 'image/jpeg', default: 'image/jpeg' })
  @IsString()
  @IsOptional()
  content_type?: string;
}

export class ConfirmStopPhotoDto {
  @ApiProperty({ example: 'stop-photos/2026/12/session-id/stop-id.jpg' })
  @IsString()
  key: string;
}

export class UpdateEvidenceSettingsDto {
  @ApiPropertyOptional({ example: 30, minimum: 1, maximum: 3650 })
  @IsInt()
  @Min(1)
  @Max(3650)
  @IsOptional()
  evidence_retention_days?: number;

  @ApiPropertyOptional({ example: 90, minimum: 1, maximum: 3650 })
  @IsInt()
  @Min(1)
  @Max(3650)
  @IsOptional()
  stop_photo_retention_days?: number;
}

export class PurgeEvidenceDto {
  @ApiProperty({ example: true, description: 'Explicit confirmation required' })
  @IsBoolean()
  confirm: boolean;

  @ApiPropertyOptional({ enum: ['expired', 'all'], default: 'expired' })
  @IsIn(['expired', 'all'])
  @IsOptional()
  mode?: 'expired' | 'all';
}
