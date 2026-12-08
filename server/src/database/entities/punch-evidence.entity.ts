import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity({ name: 'punch_evidence' })
@Index(['punchId', 'frameIndex'], { unique: true })
@Index(['createdAt'])
export class PunchEvidenceEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'punch_id', type: 'varchar', length: 36 })
  punchId: string;

  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId: string;

  @Column({ name: 'frame_index', type: 'int' })
  frameIndex: number;

  @Column({ name: 's3_key', type: 'varchar', length: 512 })
  s3Key: string;

  @Column({ name: 'content_type', type: 'varchar', length: 64 })
  contentType: string;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @Column({ name: 'frame_score', type: 'float', nullable: true })
  frameScore: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
