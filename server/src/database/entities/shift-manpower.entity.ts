import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity({ name: 'shift_manpower' })
@Index('IX_shift_manpower_lookup', ['shiftId', 'effectiveFrom', 'id'])
export class ShiftManpowerEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'shift_id', type: 'int' })
  shiftId: number;

  @Column({ name: 'effective_from', type: 'varchar', length: 10 })
  effectiveFrom: string;

  @Column({ name: 'approved_count', type: 'int' })
  approvedCount: number;

  @Column({ name: 'required_count', type: 'int' })
  requiredCount: number;

  @Column({ name: 'updated_by', type: 'varchar', length: 64, nullable: true })
  updatedBy?: string | null;

  @CreateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
