import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsArray } from 'class-validator';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Rahul Sharma', description: 'Updated full employee name' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({ example: 'EMPLOYEE', description: 'Updated role name' })
  @IsString()
  @IsOptional()
  role?: string;

  @ApiPropertyOptional({ example: 'DEFAULT_OFFICE', description: 'Primary office site ID' })
  @IsString()
  @IsOptional()
  site_code?: string;

  @ApiPropertyOptional({ example: ['DEFAULT_OFFICE'], description: 'Assigned office site IDs' })
  @IsArray()
  @IsOptional()
  site_codes?: string[];
}
