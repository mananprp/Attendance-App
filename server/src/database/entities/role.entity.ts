import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { RolePermissionEntity } from './role-permission.entity';

@Entity({ name: 'roles' })
export class RoleEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'name', type: 'varchar', length: 64, unique: true })
  name: string;

  @Column({ name: 'description', type: 'varchar', length: 256, nullable: true })
  description?: string | null;

  @Column({ name: 'is_system', default: false })
  isSystem: boolean;

  @Column({ name: 'capture_evidence', default: false })
  captureEvidence: boolean;

  @Column({ name: 'counts_towards_manpower', default: true })
  countsTowardsManpower: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => RolePermissionEntity, (rp) => rp.role)
  permissions: RolePermissionEntity[];
}
