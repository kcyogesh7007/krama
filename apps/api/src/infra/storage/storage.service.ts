import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  NotFound,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Logger } from '@nestjs/common';
import { PRESIGNED_URL_MAX_SECONDS } from '@krama/shared';
import { tenantId } from '../context/request-context';
import { TenantIsolationError } from '../prisma/tenant.extension';

/**
 * File storage port. The API never streams user files itself: browsers upload and download
 * directly with short-lived presigned URLs. Only server-generated PDFs are written by the API.
 *
 * Every method checks that the key belongs to the current organisation (`org/{orgId}/...`), so
 * a bug that mixes up ids can't hand out a URL to another tenant's file.
 */
export abstract class StorageService {
  abstract presignUpload(
    key: string,
    file: UploadSpec,
    expiresIn?: number,
  ): Promise<PresignedUpload>;
  abstract presignDownload(key: string, opts?: DownloadOptions): Promise<PresignedDownload>;
  /** Size and type of a stored object, or null if it doesn't exist. */
  abstract head(key: string): Promise<{ sizeBytes: number; contentType: string | null } | null>;
  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Optional startup work (e.g. creating the dev bucket). */
  async init(): Promise<void> {}
}

export interface UploadSpec {
  contentType: string;
  sizeBytes: number;
}

export interface PresignedUpload {
  url: string;
  method: 'PUT';
  /** The browser must send exactly these headers; they are part of the signature. */
  headers: Record<string, string>;
  expiresAt: string;
}

export interface DownloadOptions {
  /** Suggested file name for the browser's save dialog. */
  fileName?: string;
  /** Show in the browser (PDF viewer) instead of downloading. */
  inline?: boolean;
  expiresIn?: number;
}

export interface PresignedDownload {
  url: string;
  expiresAt: string;
}

const DEFAULT_EXPIRY_SECONDS = 300;

/** Never longer than 10 minutes, whatever the caller asks for. */
export function clampExpiry(seconds = DEFAULT_EXPIRY_SECONDS): number {
  return Math.max(1, Math.min(Math.floor(seconds), PRESIGNED_URL_MAX_SECONDS));
}

export function assertKeyInTenant(key: string): void {
  if (!key.startsWith(`org/${tenantId()}/`) || key.includes('..')) {
    throw new TenantIsolationError('Storage key does not belong to the current organisation');
  }
}

/** RFC 6266 filename, ASCII-safe (non-ASCII names fall back to the encoded form). */
function contentDisposition(fileName: string | undefined, inline: boolean | undefined) {
  const type = inline ? 'inline' : 'attachment';
  if (!fileName) return type;
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

const expiresAt = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

export interface S3Settings {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  createBucket: boolean;
}

export class S3StorageService extends StorageService {
  private readonly client: S3Client;
  private readonly logger = new Logger('Storage');

  constructor(private readonly settings: S3Settings) {
    super();
    this.client = new S3Client({
      endpoint: settings.endpoint,
      region: settings.region,
      forcePathStyle: settings.forcePathStyle,
      credentials: {
        accessKeyId: settings.accessKeyId,
        secretAccessKey: settings.secretAccessKey,
      },
      // Newer SDKs add CRC32 checksums to uploads by default. Browsers uploading to a presigned
      // URL can't compute them, and R2/SeaweedFS don't need them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  override async init(): Promise<void> {
    if (!this.settings.createBucket) return;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.settings.bucket }));
    } catch {
      try {
        await this.client.send(new CreateBucketCommand({ Bucket: this.settings.bucket }));
        this.logger.log(`Created bucket ${this.settings.bucket}`);
      } catch (err) {
        // Don't block startup: storage may come up after the API in docker-compose.
        this.logger.warn(`Could not create bucket ${this.settings.bucket}: ${(err as Error).name}`);
      }
    }
  }

  async presignUpload(key: string, file: UploadSpec, expiresIn?: number) {
    assertKeyInTenant(key);
    const seconds = clampExpiry(expiresIn);
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.settings.bucket,
        Key: key,
        ContentType: file.contentType,
        ContentLength: file.sizeBytes,
      }),
      // Sign the type and length so the browser can't upload something else (R2 has no POST
      // policies). The size is checked again with HEAD when the upload is confirmed.
      { expiresIn: seconds, signableHeaders: new Set(['content-type', 'content-length']) },
    );
    return {
      url,
      method: 'PUT' as const,
      headers: { 'Content-Type': file.contentType },
      expiresAt: expiresAt(seconds),
    };
  }

  async presignDownload(key: string, opts: DownloadOptions = {}) {
    assertKeyInTenant(key);
    const seconds = clampExpiry(opts.expiresIn);
    const url = await getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.settings.bucket,
        Key: key,
        ResponseContentDisposition: contentDisposition(opts.fileName, opts.inline),
      }),
      { expiresIn: seconds },
    );
    return { url, expiresAt: expiresAt(seconds) };
  }

  async head(key: string) {
    assertKeyInTenant(key);
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.settings.bucket, Key: key }),
      );
      return { sizeBytes: res.ContentLength ?? 0, contentType: res.ContentType ?? null };
    } catch (err) {
      if (err instanceof NotFound || (err as { name?: string }).name === 'NotFound') return null;
      throw err;
    }
  }

  async put(key: string, body: Buffer, contentType: string) {
    assertKeyInTenant(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.settings.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }
}

/** Tests: objects live in a Map. `simulateUpload` stands in for the browser's PUT. */
export class MemoryStorageService extends StorageService {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async presignUpload(key: string, file: UploadSpec, expiresIn?: number) {
    assertKeyInTenant(key);
    const seconds = clampExpiry(expiresIn);
    return {
      url: `memory://upload/${encodeURIComponent(key)}?expires=${seconds}`,
      method: 'PUT' as const,
      headers: { 'Content-Type': file.contentType },
      expiresAt: expiresAt(seconds),
    };
  }

  async presignDownload(key: string, opts: DownloadOptions = {}) {
    assertKeyInTenant(key);
    const seconds = clampExpiry(opts.expiresIn);
    return {
      url: `memory://download/${encodeURIComponent(key)}?expires=${seconds}`,
      expiresAt: expiresAt(seconds),
    };
  }

  async head(key: string) {
    assertKeyInTenant(key);
    const obj = this.objects.get(key);
    return obj ? { sizeBytes: obj.body.length, contentType: obj.contentType } : null;
  }

  async put(key: string, body: Buffer, contentType: string) {
    assertKeyInTenant(key);
    this.objects.set(key, { body, contentType });
  }

  simulateUpload(key: string, sizeBytes: number, contentType: string) {
    this.objects.set(key, { body: Buffer.alloc(sizeBytes), contentType });
  }

  /** The key inside a memory:// URL, so tests can check which object a URL points to. */
  static keyFromUrl(url: string): string {
    const match = /^memory:\/\/(?:upload|download)\/([^?]+)/.exec(url);
    if (!match) throw new Error(`Not a memory storage URL: ${url}`);
    return decodeURIComponent(match[1]!);
  }
}

/** Object keys. Everything a tenant owns lives under org/{orgId}/. */
export const storageKeys = {
  document: (orgId: string, caseId: string, documentId: string, ext: string) =>
    `org/${orgId}/cases/${caseId}/documents/${documentId}${ext}`,
  agreementPdf: (orgId: string, caseId: string, agreementId: string, version: number) =>
    `org/${orgId}/cases/${caseId}/agreements/${agreementId}-v${version}.pdf`,
  receiptPdf: (orgId: string, caseId: string, paymentId: string) =>
    `org/${orgId}/cases/${caseId}/receipts/${paymentId}.pdf`,
};
