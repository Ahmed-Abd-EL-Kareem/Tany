import { Readable } from 'node:stream';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';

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
 * Storage service factory that returns Cloudinary in real environments
 * and FakeStorageService in test or when Cloudinary is not configured.
 */
export function resolveStorageService(): StorageService {
  if (
    process.env.NODE_ENV === 'test' ||
    !config.CLOUDINARY_CLOUD_NAME ||
    !config.CLOUDINARY_API_KEY ||
    !config.CLOUDINARY_API_SECRET
  ) {
    return new FakeStorageService();
  }

  return new CloudinaryStorageService();
}

export const defaultStorageService: StorageService = resolveStorageService();
