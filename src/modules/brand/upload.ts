import { BadRequestError } from '@/platform/errors.js';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export type BrandAssetType = 'logo' | 'logo_dark' | 'favicon';

export const ALLOWED_ASSET_TYPES = new Set<BrandAssetType>(['logo', 'logo_dark', 'favicon']);

export interface FileToValidate {
  buffer: Buffer;
  mimetype: string;
  originalname?: string;
  size: number;
}

/**
 * Validates file buffer, size, MIME type, and magic bytes for brand asset uploads.
 * Rejects SVGs, non-image files, oversized files, and mismatched headers.
 */
export function validateBrandImageFile(file: FileToValidate): { detectedType: string } {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestError('Upload file is required and cannot be empty');
  }

  // 1. Check size
  if (file.size > MAX_UPLOAD_BYTES || file.buffer.length > MAX_UPLOAD_BYTES) {
    throw new BadRequestError(`File size exceeds 2MB limit (received ${file.size} bytes)`);
  }

  // 2. Explicitly reject SVG before any other checks
  const filename = (file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();
  if (mime === 'image/svg+xml' || filename.endsWith('.svg')) {
    throw new BadRequestError(
      'SVG images are not allowed for security reasons. Please upload PNG, JPG, or WebP.',
    );
  }

  // Check SVG content signatures in buffer
  const sample = file.buffer.slice(0, 100).toString('utf-8').toLowerCase();
  if (sample.includes('<svg') || sample.includes('<?xml')) {
    throw new BadRequestError(
      'SVG images are not allowed for security reasons. Please upload PNG, JPG, or WebP.',
    );
  }

  // 3. MIME allowlist check
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new BadRequestError(
      `Disallowed file type "${file.mimetype}". Allowed types: PNG, JPEG, WebP.`,
    );
  }

  // 4. Magic-byte verification for defense in depth
  const buf = file.buffer;

  // PNG: 89 50 4E 47 (\x89PNG)
  const isPng =
    buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;

  // JPEG: FF D8 FF
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

  // WebP: 'RIFF' at 0..3 and 'WEBP' at 8..11
  const isWebp =
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP';

  if (!isPng && !isJpeg && !isWebp) {
    throw new BadRequestError(
      'File content does not match allowed image formats (corrupted or disguised file)',
    );
  }

  // Cross-check magic bytes against claimed MIME type
  if (mime === 'image/png' && !isPng) {
    throw new BadRequestError('MIME type claimed PNG but magic bytes do not match PNG');
  }
  if (mime === 'image/jpeg' && !isJpeg) {
    throw new BadRequestError('MIME type claimed JPEG but magic bytes do not match JPEG');
  }
  if (mime === 'image/webp' && !isWebp) {
    throw new BadRequestError('MIME type claimed WebP but magic bytes do not match WebP');
  }

  const detectedType = isPng ? 'png' : isJpeg ? 'jpg' : 'webp';
  return { detectedType };
}

/**
 * Validates and normalizes asset target type ('logo' | 'logo_dark' | 'favicon').
 */
export function normalizeAssetType(input?: string): BrandAssetType {
  if (!input) return 'logo';
  const trimmed = input.trim().toLowerCase() as BrandAssetType;
  if (!ALLOWED_ASSET_TYPES.has(trimmed)) {
    throw new BadRequestError(
      `Invalid assetType "${input}". Allowed values: logo, logo_dark, favicon.`,
    );
  }
  return trimmed;
}
