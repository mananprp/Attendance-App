import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';

export class ShiftManpowerEntryDto {
  @ApiProperty({ example: 1, required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  shift_id?: number;

  @ApiProperty({ example: 'A', required: false })
  @IsOptional()
  @IsString()
  shift_name?: string;

  @ApiProperty({ example: 10, required: false })
  @IsOptional()
  @IsInt()
  @Min(0)
  approved_count?: number;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(0)
  required_count: number;
}

export class UpsertManpowerDto {
  @ApiProperty({ example: 'DEFAULT_OFFICE' })
  @IsString()
  @IsNotEmpty()
  site_code: string;

  @ApiProperty({ example: '2026-12-10' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'effective_from must be YYYY-MM-DD' })
  effective_from: string;

  @ApiProperty({ type: [ShiftManpowerEntryDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ShiftManpowerEntryDto)
  entries: ShiftManpowerEntryDto[];
}
