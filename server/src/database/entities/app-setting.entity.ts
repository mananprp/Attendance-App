import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'app_settings' })
export class AppSettingEntity {
  @PrimaryColumn({ name: 'setting_key', type: 'varchar', length: 64 })
  settingKey: string;

  @Column({ name: 'setting_value', type: 'varchar', length: 255 })
  settingValue: string;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
