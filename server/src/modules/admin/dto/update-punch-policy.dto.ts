import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdatePunchPolicyDto {
  @ApiPropertyOptional({
    example: '1.2.1',
    description: 'Minimum Android versionName required for punches after effective_from (empty string disables)',
  })
  @IsOptional()
  @IsString()
  min_app_version_for_punch?: string;

  @ApiPropertyOptional({
    example: false,
    description: 'Whether self-punches are rejected (true) or only flagged (false) on score policy violations',
  })
  @IsOptional()
  @IsBoolean()
  enforce_score_policy_self?: boolean;

  @ApiPropertyOptional({
    example: 24,
    description: 'Hours after a supervisor-marked punch before flagging FLAG_PROXY_NO_EVIDENCE if no frames exist',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  proxy_evidence_grace_hours?: number;
}
