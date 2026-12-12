import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { UserEntity } from './user.entity';
import { SyncBatchEntity } from './sync-batch.entity';

export enum PunchType {
  IN = 'IN',
  OUT = 'OUT',
}

export enum TimeSource {
  NTP = 'NTP',
  DEVICE = 'DEVICE',
}

export enum LocationType {
  OFFICE = 'OFFICE',
  NEW_LOCATION = 'NEW_LOCATION',
}

export enum PunchMethod {
  SELF = 'SELF',
  SUPERVISOR = 'SUPERVISOR',
}

@Entity({ name: 'attendance_punches' })
@Index(['userId', 'dateLocal'])
@Index(['siteCode', 'dateLocal'])
export class AttendancePunchEntity {
  @PrimaryColumn({ name: 'punch_uuid', type: 'varchar', length: 36 })
  punchUuid: string;

  @Column({
    name: 'location_type',
    type: 'varchar',
    length: 16,
    default: LocationType.OFFICE,
  })
  locationType: LocationType;

  @Column({
    name: 'shift_type',
    type: 'varchar',
    length: 64,
    default: 'GENERAL',
  })
  shiftType: string;

  @Column({ name: 'shift_id', type: 'int', nullable: true })
  shiftId: number | null;

  @Column({ name: 'shift_name', type: 'varchar', length: 64, nullable: true })
  shiftName: string | null;

  @Column({ name: 'shift_date', type: 'varchar', length: 10, nullable: true })
  shiftDate: string | null;

  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId: string;

  @Column({ name: 'date_local', type: 'varchar', length: 10 })
  dateLocal: string;

  @Column({ name: 'type', type: 'varchar', length: 8 })
  type: PunchType;

  @Column({ name: 'punch_time_utc', type: 'datetime' })
  punchTimeUtc: Date;

  @Column({
    name: 'time_source',
    type: 'varchar',
    length: 16,
    default: TimeSource.NTP,
  })
  timeSource: TimeSource;

  @Column({ name: 'time_unverified', default: false })
  timeUnverified: boolean;

  @Column({
    name: 'latitude',
    type: 'decimal',
    precision: 10,
    scale: 7,
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) => (value != null ? parseFloat(value as string) : value),
    },
  })
  latitude: number;

  @Column({
    name: 'longitude',
    type: 'decimal',
    precision: 10,
    scale: 7,
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) => (value != null ? parseFloat(value as string) : value),
    },
  })
  longitude: number;

  @Column({
    name: 'distance_m',
    type: 'decimal',
    precision: 8,
    scale: 2,
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) => (value != null ? parseFloat(value as string) : value),
    },
  })
  distanceM: number;

  @Column({
    name: 'match_score',
    type: 'decimal',
    precision: 5,
    scale: 4,
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) => (value != null ? parseFloat(value as string) : value),
    },
  })
  matchScore: number;

  @Column({
    name: 'match_score_raw',
    type: 'decimal',
    precision: 5,
    scale: 4,
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | number | null) => (value != null ? parseFloat(value as string) : null),
    },
  })
  matchScoreRaw: number | null;

  @Column({ name: 'image_path', type: 'varchar', length: 512, nullable: true })
  imagePath: string | null;

  @Column({ name: 'frame_scores', type: 'varchar', length: 256, nullable: true })
  frameScores: string | null;

  @Column({ name: 'app_version', type: 'varchar', length: 32, nullable: true })
  appVersion: string | null;

  @Column({ name: 'ref_user_id', type: 'varchar', length: 64, nullable: true })
  refUserId: string | null;

  @Column({ name: 'ref_photo_hash', type: 'varchar', length: 128, nullable: true })
  refPhotoHash: string | null;

  @Column({ name: 'ref_photo_version', type: 'int', nullable: true })
  refPhotoVersion: number | null;

  @Column({ name: 'review_flags', type: 'varchar', length: 256, nullable: true })
  reviewFlags: string | null;

  @Column({ name: 'sync_batch_id', type: 'varchar', length: 36, nullable: true })
  syncBatchId: string | null;

  @Column({ name: 'site_code', type: 'varchar', length: 64, nullable: true })
  siteCode: string | null;

  @Column({
    name: 'method',
    type: 'varchar',
    length: 16,
    default: PunchMethod.SELF,
  })
  method: string;

  @Column({ name: 'marked_by_user_id', type: 'varchar', length: 64, nullable: true })
  markedByUserId: string | null;

  @Column({
    name: 'marker_latitude',
    type: 'decimal',
    precision: 10,
    scale: 7,
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | number | null) => (value != null ? parseFloat(value as string) : null),
    },
  })
  markerLatitude: number | null;

  @Column({
    name: 'marker_longitude',
    type: 'decimal',
    precision: 10,
    scale: 7,
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | number | null) => (value != null ? parseFloat(value as string) : null),
    },
  })
  markerLongitude: number | null;

  @Column({
    name: 'marker_distance_m',
    type: 'decimal',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | number | null) => (value != null ? parseFloat(value as string) : null),
    },
  })
  markerDistanceM: number | null;

  @Column({ name: 'deleted_at', type: 'datetime', nullable: true })
  deletedAt: Date | null;

  @Column({ name: 'deleted_by', type: 'varchar', length: 64, nullable: true })
  deletedBy: string | null;

  @Column({ name: 'delete_reason', type: 'varchar', length: 256, nullable: true })
  deleteReason: string | null;

  @CreateDateColumn({ name: 'received_at' })
  receivedAt: Date;

  @ManyToOne(() => UserEntity, (user) => user.punches, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @ManyToOne(() => SyncBatchEntity, (batch) => batch.punches, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'sync_batch_id' })
  syncBatch: SyncBatchEntity | null;
}
