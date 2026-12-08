import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class UpdateUserRoleDto {
  @ApiProperty({ example: 'ADMIN', description: 'Role name to set (must exist in roles table)' })
  @IsString()
  @IsNotEmpty()
  role: string;
}
