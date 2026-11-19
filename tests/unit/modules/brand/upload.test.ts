import { describe, it, expect } from 'vitest';
import {
  validateBrandImageFile,
  normalizeAssetType,
  MAX_UPLOAD_BYTES,
} from '@/modules/brand/upload.js';
import { BadRequestError } from '@/platform/errors.js';

describe('brand/upload', () => {
  // Minimal valid image buffers
  const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpegBuffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const webpBuffer = Buffer.from([
    0x52,
    0x49,
    0x46,
    0x46, // 'RIFF'
    0x00,
    0x00,
    0x00,
    0x00, // length
    0x57,
    0x45,
    0x42,
    0x50, // 'WEBP'
  ]);

  describe('validateBrandImageFile', () => {
    it('accepts valid PNG buffer', () => {
      const result = validateBrandImageFile({
        buffer: pngBuffer,
        mimetype: 'image/png',
        originalname: 'logo.png',
        size: pngBuffer.length,
      });

      expect(result.detectedType).toBe('png');
    });

    it('accepts valid JPEG buffer', () => {
      const result = validateBrandImageFile({
        buffer: jpegBuffer,
        mimetype: 'image/jpeg',
        originalname: 'logo.jpg',
        size: jpegBuffer.length,
      });

      expect(result.detectedType).toBe('jpg');
    });

    it('accepts valid WebP buffer', () => {
      const result = validateBrandImageFile({
        buffer: webpBuffer,
        mimetype: 'image/webp',
        originalname: 'favicon.webp',
        size: webpBuffer.length,
      });

      expect(result.detectedType).toBe('webp');
    });

    it('rejects empty file with BadRequestError', () => {
      expect(() =>
        validateBrandImageFile({
          buffer: Buffer.alloc(0),
          mimetype: 'image/png',
          size: 0,
        }),
      ).toThrow(BadRequestError);
    });

    it('rejects files exceeding 2MB with BadRequestError', () => {
      const oversized = Buffer.alloc(MAX_UPLOAD_BYTES + 10);
      expect(() =>
        validateBrandImageFile({
          buffer: oversized,
          mimetype: 'image/png',
          size: oversized.length,
        }),
      ).toThrow(BadRequestError);
    });

    it('rejects SVG by MIME type with BadRequestError', () => {
      const svgBuffer = Buffer.from('<svg></svg>');
      expect(() =>
        validateBrandImageFile({
          buffer: svgBuffer,
          mimetype: 'image/svg+xml',
          originalname: 'icon.svg',
          size: svgBuffer.length,
        }),
      ).toThrow(/SVG images are not allowed/);
    });

    it('rejects SVG by file extension with BadRequestError', () => {
      const fakeSvg = Buffer.from('not really an svg but named like one');
      expect(() =>
        validateBrandImageFile({
          buffer: fakeSvg,
          mimetype: 'image/png',
          originalname: 'malicious.svg',
          size: fakeSvg.length,
        }),
      ).toThrow(/SVG images are not allowed/);
    });

    it('rejects SVG by content signature even with PNG extension/mime', () => {
      const disguisedSvg = Buffer.from('<?xml version="1.0"?><svg></svg>');
      expect(() =>
        validateBrandImageFile({
          buffer: disguisedSvg,
          mimetype: 'image/png',
          originalname: 'harmless.png',
          size: disguisedSvg.length,
        }),
      ).toThrow(/SVG images are not allowed/);
    });

    it('rejects disguised executable claiming to be PNG', () => {
      const exeBuffer = Buffer.from('MZ...fake executable content');
      expect(() =>
        validateBrandImageFile({
          buffer: exeBuffer,
          mimetype: 'image/png',
          originalname: 'evil.png',
          size: exeBuffer.length,
        }),
      ).toThrow(/corrupted or disguised/);
    });

    it('rejects unsupported mime type (e.g. PDF)', () => {
      const pdfBuffer = Buffer.from('%PDF-1.4');
      expect(() =>
        validateBrandImageFile({
          buffer: pdfBuffer,
          mimetype: 'application/pdf',
          originalname: 'doc.pdf',
          size: pdfBuffer.length,
        }),
      ).toThrow(/Disallowed file type/);
    });
  });

  describe('normalizeAssetType', () => {
    it('defaults to "logo" when omitted or empty', () => {
      expect(normalizeAssetType()).toBe('logo');
      expect(normalizeAssetType('')).toBe('logo');
    });

    it('accepts valid asset types (logo, logo_dark, favicon)', () => {
      expect(normalizeAssetType('logo')).toBe('logo');
      expect(normalizeAssetType('logo_dark')).toBe('logo_dark');
      expect(normalizeAssetType('favicon')).toBe('favicon');
      expect(normalizeAssetType('FAVICON ')).toBe('favicon');
    });

    it('rejects unknown asset type with BadRequestError', () => {
      expect(() => normalizeAssetType('banner')).toThrow(/Invalid assetType/);
    });
  });
});
