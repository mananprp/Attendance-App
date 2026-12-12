import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity({ name: 'punch_rejections' })
@Index('IX_punch_rejections_site_date', ['siteCode', 'shiftDate'])
@Index('IX_punch_rejections_user_date', ['userId', 'shiftDate'])
export class PunchRejectionEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'punch_uuid', type: 'varchar', length: 36 })
  punchUuid: string;

  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId: string;

  @Column({ name: 'site_code', type: 'varchar', length: 64, nullable: true })
  siteCode: string | null;

  @Column({ name: 'shift_id', type: 'int', nullable: true })
  shiftId: number | null;

  @Column({ name: 'shift_name', type: 'varchar', length: 64, nullable: true })
  shiftName: string | null;

  @Column({ name: 'shift_date', type: 'varchar', length: 10, nullable: true })
  shiftDate: string | null;

  @Column({ name: 'type', type: 'varchar', length: 8 })
  type: string;

  @Column({ name: 'method', type: 'varchar', length: 16, default: 'SELF' })
  method: string;

  @Column({ name: 'marked_by_user_id', type: 'varchar', length: 64, nullable: true })
  markedByUserId: string | null;

  @Column({ name: 'rejection_code', type: 'varchar', length: 64 })
  rejectionCode: string;

  @Column({ name: 'rejection_reason', type: 'varchar', length: 512 })
  rejectionReason: string;

  @Column({ name: 'punch_time_utc', type: 'datetime' })
  punchTimeUtc: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
