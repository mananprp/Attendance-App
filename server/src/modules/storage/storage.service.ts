import { Injectable, Logger } from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  DeleteObjectsCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface ObjectHeadResult {
  exists: boolean;
  contentType?: string;
  sizeBytes?: number;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: 's3' | 'local';
  private readonly s3Client: S3Client | null = null;
  private readonly bucket: string;
  private readonly prefix: string;
  private readonly localRoot: string;
  private readonly localSecret: string;

  constructor() {
    const requestedDriver = (process.env.STORAGE_DRIVER || '').trim().toLowerCase();
    const hasS3Config = Boolean(process.env.S3_BUCKET && process.env.S3_ENDPOINT);
    this.driver =
      requestedDriver === 's3' || (requestedDriver !== 'local' && hasS3Config)
        ? 's3'
        : 'local';

    this.bucket = (process.env.S3_BUCKET || '').trim();
    this.prefix = (process.env.S3_PREFIX || '').replace(/^\/+|\/+$/g, '');
    this.localRoot = path.resolve(
      process.env.STORAGE_LOCAL_DIR || path.join(process.env.UPLOAD_DIR || 'uploads', 'storage'),
    );
    this.localSecret = process.env.JWT_SECRET || 'local-storage-dev-secret';

    if (this.driver === 's3') {
      const endpoint = (process.env.S3_ENDPOINT || '').trim();
      const region = (process.env.S3_REGION || 'us-east-1').trim();
      const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
      const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
      const forcePathStyle = process.env.S3_FORCE_PATH_STYLE !== 'false';

      this.s3Client = new S3Client({
        endpoint: endpoint || undefined,
        region,
        forcePathStyle,
        credentials:
          accessKeyId && secretAccessKey
            ? { accessKeyId, secretAccessKey }
            : undefined,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      });
      this.logger.log(`StorageService initialized in S3 mode (region=${region}, pathStyle=${forcePathStyle})`);
    } else {
      fs.mkdirSync(this.localRoot, { recursive: true });
      this.logger.log(`StorageService initialized in local-disk mode (${this.localRoot})`);
    }
  }

  getDriver(): 's3' | 'local' {
    return this.driver;
  }

  private resolveKey(key: string): string {
    const clean = key.replace(/^\/+/, '');
    return this.prefix ? `${this.prefix}/${clean}` : clean;
  }

  private resolveLocalPath(key: string): string {
    const clean = key.replace(/^\/+/, '').replace(/\.\./g, '');
    const fullPath = path.resolve(this.localRoot, clean);
    if (!fullPath.startsWith(this.localRoot)) {
      throw new Error('Invalid storage key path');
    }
    return fullPath;
  }

  private signLocalParams(
    action: 'put' | 'get',
    key: string,
    expiresAt: number,
    contentType?: string,
    contentLength?: number,
  ): string {
    const payload = `${action}|${key}|${expiresAt}|${contentType || ''}|${contentLength ?? ''}`;
    return crypto.createHmac('sha256', this.localSecret).update(payload).digest('hex');
  }

  verifyLocalSignature(
    action: 'put' | 'get',
    key: string,
    expiresAt: number,
    sig: string,
    contentType?: string,
    contentLength?: number,
  ): boolean {
    if (!expiresAt || Date.now() > expiresAt) return false;
    const expected = this.signLocalParams(action, key, expiresAt, contentType, contentLength);
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig || ''));
    } catch {
      return false;
    }
  }

  async getPresignedPutUrl(
    key: string,
    contentType: string,
    contentLength: number,
    expiresInSeconds = 600,
  ): Promise<string> {
    if (this.driver === 's3' && this.s3Client) {
      const cmd = new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.resolveKey(key),
        ContentType: contentType,
        ContentLength: contentLength,
      });
      return getSignedUrl(this.s3Client, cmd, { expiresIn: expiresInSeconds });
    }

    const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const expiresAt = Date.now() + expiresInSeconds * 1000;
    const sig = this.signLocalParams('put', key, expiresAt, contentType, contentLength);
    const params = new URLSearchParams({
      key,
      expires: String(expiresAt),
      ct: contentType,
      len: String(contentLength),
      sig,
    });
    return `${baseUrl}/v1/storage/local?${params.toString()}`;
  }

  async getPresignedGetUrl(key: string, expiresInSeconds = 300): Promise<string> {
    if (this.driver === 's3' && this.s3Client) {
      const cmd = new GetObjectCommand({
        Bucket: this.bucket,
        Key: this.resolveKey(key),
      });
      return getSignedUrl(this.s3Client, cmd, { expiresIn: expiresInSeconds });
    }

    const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const expiresAt = Date.now() + expiresInSeconds * 1000;
    const sig = this.signLocalParams('get', key, expiresAt);
    const params = new URLSearchParams({
      key,
      expires: String(expiresAt),
      sig,
    });
    return `${baseUrl}/v1/storage/local?${params.toString()}`;
  }

  async headObject(key: string): Promise<ObjectHeadResult> {
    if (this.driver === 's3' && this.s3Client) {
      try {
        const res = await this.s3Client.send(
          new HeadObjectCommand({
            Bucket: this.bucket,
            Key: this.resolveKey(key),
          }),
        );
        return {
          exists: true,
          contentType: res.ContentType,
          sizeBytes: res.ContentLength,
        };
      } catch (err: any) {
        if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
          return { exists: false };
        }
        throw err;
      }
    }

    const filePath = this.resolveLocalPath(key);
    if (!fs.existsSync(filePath)) {
      return { exists: false };
    }
    const stat = fs.statSync(filePath);
    const metaPath = `${filePath}.meta.json`;
    let contentType = 'image/jpeg';
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta.contentType) contentType = meta.contentType;
      } catch {
        // ignore
      }
    }
    return {
      exists: true,
      contentType,
      sizeBytes: stat.size,
    };
  }

  async writeLocalObject(key: string, body: Buffer, contentType: string): Promise<void> {
    const filePath = this.resolveLocalPath(key);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, body);
    fs.writeFileSync(`${filePath}.meta.json`, JSON.stringify({ contentType }));
  }

  readLocalObject(key: string): { body: Buffer; contentType: string } | null {
    const filePath = this.resolveLocalPath(key);
    if (!fs.existsSync(filePath)) return null;
    const body = fs.readFileSync(filePath);
    let contentType = 'image/jpeg';
    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta.contentType) contentType = meta.contentType;
      } catch {
        // ignore
      }
    }
    return { body, contentType };
  }

  async deleteAllVersions(key: string): Promise<void> {
    if (this.driver === 's3' && this.s3Client) {
      const fullKey = this.resolveKey(key);
      const versionsToDelete: Array<{ Key: string; VersionId?: string }> = [];

      let keyMarker: string | undefined;
      let versionIdMarker: string | undefined;
      let truncated = true;

      while (truncated) {
        const listed = await this.s3Client.send(
          new ListObjectVersionsCommand({
            Bucket: this.bucket,
            Prefix: fullKey,
            KeyMarker: keyMarker,
            VersionIdMarker: versionIdMarker,
          }),
        );

        for (const v of listed.Versions || []) {
          if (v.Key === fullKey && v.VersionId) {
            versionsToDelete.push({ Key: fullKey, VersionId: v.VersionId });
          }
        }
        for (const dm of listed.DeleteMarkers || []) {
          if (dm.Key === fullKey && dm.VersionId) {
            versionsToDelete.push({ Key: fullKey, VersionId: dm.VersionId });
          }
        }

        truncated = Boolean(listed.IsTruncated);
        keyMarker = listed.NextKeyMarker;
        versionIdMarker = listed.NextVersionIdMarker;
      }

      if (versionsToDelete.length > 0) {
        for (let i = 0; i < versionsToDelete.length; i += 1000) {
          const batch = versionsToDelete.slice(i, i + 1000);
          await this.s3Client.send(
            new DeleteObjectsCommand({
              Bucket: this.bucket,
              Delete: { Objects: batch, Quiet: true },
            }),
          );
        }
      } else {
        await this.s3Client.send(
          new DeleteObjectCommand({
            Bucket: this.bucket,
            Key: fullKey,
          }),
        );
      }
      return;
    }

    const filePath = this.resolveLocalPath(key);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
  }
}
