import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity({ name: 'site_shifts' })
@Index('UQ_site_shifts_site_name', ['siteCode', 'name'], { unique: true })
export class SiteShiftEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index('IX_site_shifts_site_code')
  @Column({ name: 'site_code', type: 'varchar', length: 64 })
  siteCode: string;

  @Column({ name: 'name', type: 'varchar', length: 64 })
  name: string;

  @Column({ name: 'start_time', type: 'varchar', length: 5 })
  startTime: string;

  @Column({ name: 'end_time', type: 'varchar', length: 5 })
  endTime: string;

  @Column({ name: 'crosses_midnight', default: false })
  crossesMidnight: boolean;

  @Column({ name: 'duty_minutes', type: 'int' })
  dutyMinutes: number;

  @Column({ name: 'ot_enabled', default: true })
  otEnabled: boolean;

  @Column({ name: 'ot_after_minutes', type: 'int', default: 480 })
  otAfterMinutes: number;

  @Column({ name: 'early_entry_minutes', type: 'int', default: 60 })
  earlyEntryMinutes: number;

  @Column({ name: 'late_entry_minutes', type: 'int', default: 120 })
  lateEntryMinutes: number;

  @Column({ name: 'checkout_grace_minutes', type: 'int', default: 360 })
  checkoutGraceMinutes: number;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
