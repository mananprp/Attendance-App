import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Unique,
  Index,
} from 'typeorm';

@Entity({ name: 'site_daily_snapshots' })
@Unique(['date', 'siteCode'])
@Index(['siteCode', 'date'])
export class SiteDailySnapshotEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'date', type: 'varchar', length: 10 })
  date: string;

  @Column({ name: 'site_code', type: 'varchar', length: 64 })
  siteCode: string;

  @Column({ name: 'required_manpower', type: 'int', nullable: true })
  requiredManpower: number | null;

  @Column({ name: 'assigned_count', type: 'int', default: 0 })
  assignedCount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
