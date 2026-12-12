import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsOptional, MinLength, IsArray } from 'class-validator';

export class CreateUserDto {
  @ApiProperty({ example: 'EMP1005', description: 'Unique alphanumeric employee ID' })
  @IsString()
  @IsNotEmpty()
  user_id: string;

  @ApiProperty({ example: 'Rahul Sharma', description: 'Full employee name' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: '<initial-password>', description: 'Initial login password' })
  @IsString()
  @MinLength(6)
  password: string;

  @ApiPropertyOptional({ example: 'DEFAULT_OFFICE', description: 'Office site ID' })
  @IsString()
  @IsOptional()
  site_code?: string;

  @ApiPropertyOptional({ example: ['DEFAULT_OFFICE'], description: 'Multiple office site IDs' })
  @IsArray()
  @IsOptional()
  site_codes?: string[];

  @ApiPropertyOptional({ example: 'EMPLOYEE', description: 'Role name' })
  @IsString()
  @IsOptional()
  role?: string;
}
