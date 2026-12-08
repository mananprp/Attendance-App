import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

export enum EvidenceAccessKind {
  PUNCH_EVIDENCE = 'PUNCH_EVIDENCE',
  STOP_PHOTO = 'STOP_PHOTO',
  PROXY_PHOTO = 'PROXY_PHOTO',
}

@Entity({ name: 'evidence_access_log' })
@Index(['kind', 'targetId'])
export class EvidenceAccessLogEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'admin_user_id', type: 'varchar', length: 64 })
  adminUserId: string;

  @Column({ name: 'kind', type: 'varchar', length: 32 })
  kind: EvidenceAccessKind | string;

  @Column({ name: 'target_id', type: 'varchar', length: 64 })
  targetId: string;

  @CreateDateColumn({ name: 'viewed_at' })
  viewedAt: Date;
}
