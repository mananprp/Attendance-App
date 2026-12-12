import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsArray, Matches } from 'class-validator';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'EMP1001', description: 'New Employee ID (Admins and Super Admins only)' })
  @IsString()
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{2,64}$/, { message: 'user_id must be 2-64 alphanumeric characters, underscores, or hyphens' })
  user_id?: string;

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
