import * as dotenv from 'dotenv';
dotenv.config();

import { DataSource } from 'typeorm';
import {
  UserEntity,
  UserPhotoEntity,
  OfficeConfigEntity,
  SyncBatchEntity,
  AttendancePunchEntity,
  AttendanceDayEntity,
} from '../database/entities';
import { BootstrapSeedService } from '../database/bootstrap-seed.service';

async function seed() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run seed script in production.');
  }

  const dbType = process.env.DB_TYPE || (process.env.NODE_ENV === 'test' ? 'sqlite' : 'mssql');

  const entities = [
    UserEntity,
    UserPhotoEntity,
    OfficeConfigEntity,
    SyncBatchEntity,
    AttendancePunchEntity,
    AttendanceDayEntity,
  ];

  let dataSource: DataSource;

  if (dbType === 'sqlite') {
    dataSource = new DataSource({
      type: 'sqlite',
      database: process.env.DB_SQLITE_FILE || 'attendance_dev.db',
      entities,
      synchronize: true,
    });
  } else if (dbType === 'mysql') {
    dataSource = new DataSource({
      type: 'mysql',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '3306', 10),
      username: process.env.DB_USERNAME || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_DATABASE || 'attendance_prod',
      entities,
      synchronize: true,
    });
  } else {
    dataSource = new DataSource({
      type: 'mssql',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '1433', 10),
      username: process.env.DB_USERNAME || 'sa',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_DATABASE || 'attendance_prod',
      entities,
      synchronize: true,
      options: {
        encrypt: process.env.DB_ENCRYPT === 'true',
        trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
      },
    });
  }

  console.log(`Connecting to ${dbType} database for seeding...`);
  await dataSource.initialize();
  await BootstrapSeedService.seedIfEmpty(dataSource, process.env);
  await dataSource.destroy();
  console.log('Seeding completed.');
}

seed().catch((err) => {
  console.error('Seeding error:', err);
  process.exit(1);
});
