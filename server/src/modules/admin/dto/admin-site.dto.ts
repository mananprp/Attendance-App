import { ApiProperty } from '@nestjs/swagger';

export class AdminSiteDto {
  @ApiProperty({ example: 'DEFAULT_OFFICE' })
  office_id: string;

  @ApiProperty({ example: 'Headquarters' })
  name: string;

  @ApiProperty({ example: 28.490293 })
  latitude: number;

  @ApiProperty({ example: 77.060544 })
  longitude: number;

  @ApiProperty({ example: 100 })
  radius_m: number;

  @ApiProperty({ example: 'Asia/Kolkata' })
  timezone: string;

  @ApiProperty({ example: 0.46 })
  match_threshold: number;

  @ApiProperty({ example: true })
  is_active: boolean;

  @ApiProperty({ example: 'EMP1001', required: false })
  created_by?: string;

  @ApiProperty({ example: 15, required: false, nullable: true })
  required_manpower?: number | null;

  @ApiProperty({ example: 12 })
  current_manpower: number;

  @ApiProperty({ required: false, type: [Object] })
  supervisors?: { user_id: string; name: string }[];
}
