import { Readable } from 'node:stream';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { AppError } from '@/platform/errors.js';

export interface UploadFileOptions {
  buffer: Buffer;
  mimetype: string;
  originalFilename?: string;
  folder: string;
  publicId?: string;
}

export interface UploadResult {
  url: string;
  publicId: string;
  format: string;
  bytes: number;
}

export interface StorageService {
  upload(options: UploadFileOptions): Promise<UploadResult>;
  delete?(publicId: string): Promise<void>;
}

/**
 * In-memory mock storage service for unit tests and local fallback.
 */
export class FakeStorageService implements StorageService {
  public uploadedFiles: UploadFileOptions[] = [];

  async upload(options: UploadFileOptions): Promise<UploadResult> {
    this.uploadedFiles.push(options);
    const ext = options.mimetype.split('/')[1] || 'png';
    const cleanId = options.publicId || 'asset';
    const url = `https://res.cloudinary.com/tany-fake/image/upload/v1/${options.folder}/${cleanId}.${ext}`;
    return {
      url,
      publicId: `${options.folder}/${cleanId}`,
      format: ext,
      bytes: options.buffer.length,
    };
  }

  async delete(_publicId: string): Promise<void> {
    // No-op in memory
  }

  clear(): void {
    this.uploadedFiles = [];
  }
}

/**
 * Cloudinary-backed storage service using the official Cloudinary SDK.
 */
export class CloudinaryStorageService implements StorageService {
  constructor() {
    cloudinary.config({
      cloud_name: config.CLOUDINARY_CLOUD_NAME,
      api_key: config.CLOUDINARY_API_KEY,
      api_secret: config.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }

  async upload(options: UploadFileOptions): Promise<UploadResult> {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: options.folder,
          public_id: options.publicId,
          overwrite: true,
          resource_type: 'image',
        },
        (error, result) => {
          if (error || !result) {
            logger.error({ error, folder: options.folder }, 'Cloudinary upload failed');
            return reject(error ?? new Error('Cloudinary upload failed'));
          }
          resolve({
            url: result.secure_url,
            publicId: result.public_id,
            format: result.format,
            bytes: result.bytes,
          });
        },
      );

      Readable.from(options.buffer).pipe(uploadStream);
    });
  }

  async delete(publicId: string): Promise<void> {
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch (error) {
      logger.warn({ error, publicId }, 'Failed to delete Cloudinary asset');
    }
  }
}

/**
 * Disabled storage service used when storage credentials are not configured in production.
 * Throws 503 instead of generating fake URLs.
 */
export class DisabledStorageService implements StorageService {
  async upload(_options: UploadFileOptions): Promise<UploadResult> {
    throw new AppError(
      503,
      'STORAGE_UNAVAILABLE',
      'File storage service is not configured in this environment',
    );
  }

  async delete?(_publicId: string): Promise<void> {
    throw new AppError(
      503,
      'STORAGE_UNAVAILABLE',
      'File storage service is not configured in this environment',
    );
  }
}

/**
 * Storage service factory that returns Cloudinary in real environments,
 * DisabledStorageService in production when unconfigured,
 * and FakeStorageService in test or local development.
 */
export function resolveStorageService(): StorageService {
  const isProduction = process.env.NODE_ENV === 'production';
  const cloudName =
    process.env.CLOUDINARY_CLOUD_NAME !== undefined
      ? process.env.CLOUDINARY_CLOUD_NAME
      : config.CLOUDINARY_CLOUD_NAME;
  const apiKey =
    process.env.CLOUDINARY_API_KEY !== undefined
      ? process.env.CLOUDINARY_API_KEY
      : config.CLOUDINARY_API_KEY;
  const apiSecret =
    process.env.CLOUDINARY_API_SECRET !== undefined
      ? process.env.CLOUDINARY_API_SECRET
      : config.CLOUDINARY_API_SECRET;
  const hasCloudinary = Boolean(cloudName && apiKey && apiSecret);

  if (process.env.NODE_ENV === 'test') {
    return new FakeStorageService();
  }

  if (hasCloudinary) {
    return new CloudinaryStorageService();
  }

  if (isProduction) {
    return new DisabledStorageService();
  }

  return new FakeStorageService();
}

export const defaultStorageService: StorageService = resolveStorageService();
