import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity({ name: 'site_supervisors' })
export class SiteSupervisorEntity {
  @PrimaryColumn({ name: 'site_code', type: 'varchar', length: 64 })
  siteCode: string;

  @PrimaryColumn({ name: 'user_id', type: 'varchar', length: 64 })
  userId: string;

  @Column({ name: 'assigned_by', type: 'varchar', length: 64, nullable: true })
  assignedBy?: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
