import { ApiProperty } from '@nestjs/swagger';

export class OfficeSiteDto {
  @ApiProperty({ example: 'SITE_01' })
  office_id: string;

  @ApiProperty({ example: 'Headquarters' })
  name: string;

  @ApiProperty({ example: 28.613939 })
  latitude: number;

  @ApiProperty({ example: 77.209021 })
  longitude: number;

  @ApiProperty({ example: 100 })
  radius_m: number;
}

export class AppConfigResponseDto {
  @ApiProperty({ example: 28.613939, description: 'Office latitude' })
  office_lat: number;

  @ApiProperty({ example: 77.209021, description: 'Office longitude' })
  office_lng: number;

  @ApiProperty({ example: 100, description: 'Geofence radius in meters' })
  radius_m: number;

  @ApiProperty({ example: 'Asia/Kolkata', description: 'Office timezone' })
  timezone: string;

  @ApiProperty({
    example: ['16:00', '00:00'],
    description: 'Scheduled sync time windows (HH:mm)',
    type: [String],
  })
  sync_windows: string[];

  @ApiProperty({
    example: 30,
    description: 'Random jitter window before sync in minutes',
  })
  sync_jitter_minutes: number;

  @ApiProperty({
    example: 0.55,
    description: 'Minimum cosine similarity threshold for face match',
  })
  match_threshold: number;

  @ApiProperty({
    example: 2,
    description: 'Minimum candidate frames passing match threshold',
    required: false,
    default: 2,
  })
  min_frames_passing?: number;

  @ApiProperty({
    example: 0.5,
    description: 'Minimum pairwise cosine similarity across selected live frames',
    required: false,
    default: 0.5,
  })
  min_pairwise_consistency?: number;

  @ApiProperty({
    example: 0.75,
    description: 'Minimum lowest-frame score ratio relative to match_threshold',
    required: false,
    default: 0.75,
  })
  min_frame_floor_ratio?: number;

  @ApiProperty({
    example: true,
    description: 'Whether evidence capture is always required for supervisor-marked punches',
    required: false,
    default: true,
  })
  proxy_evidence_required?: boolean;

  @ApiProperty({
    example: 2.0,
    description: 'Minimum dominant-to-secondary face size ratio for proxy capture',
    required: false,
    default: 2.0,
  })
  proxy_min_dominant_face_ratio?: number;

  @ApiProperty({
    example: 3,
    description: 'Maximum consecutive failed match attempts before cooldown',
    required: false,
    default: 3,
  })
  max_failed_attempts?: number;

  @ApiProperty({
    example: 60,
    description: 'Cooldown seconds after exceeding maximum failed attempts',
    required: false,
    default: 60,
  })
  cooldown_seconds?: number;

  @ApiProperty({
    type: [OfficeSiteDto],
    description: 'All assigned office sites for this user',
    required: false,
  })
  assigned_sites?: OfficeSiteDto[];
}

export class AppVersionResponseDto {
  @ApiProperty({ example: 3, description: 'Latest available Android versionCode' })
  latest_version_code: number;

  @ApiProperty({ example: '1.0.2', description: 'Latest available Android versionName' })
  latest_version_name: string;

  @ApiProperty({
    example: 'https://github.com/mananprp/attendance-app-releases/releases/download/v1.0.2/app-release.apk',
    nullable: true,
  })
  apk_download_url: string | null;

  @ApiProperty({
    example: 'Fixes vehicle trip tracking & adds route map',
    nullable: true,
  })
  release_notes: string | null;
}
