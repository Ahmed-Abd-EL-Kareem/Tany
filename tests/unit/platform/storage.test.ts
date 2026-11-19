import { describe, it, expect } from 'vitest';
import { FakeStorageService, resolveStorageService } from '@/platform/storage.js';

describe('platform/storage', () => {
  describe('FakeStorageService', () => {
    it('stores file in memory and returns deterministic URL and metadata', async () => {
      const storage = new FakeStorageService();
      const buffer = Buffer.from('fake-image-bytes');

      const result = await storage.upload({
        buffer,
        mimetype: 'image/png',
        originalFilename: 'logo.png',
        folder: 'tany/brands/biz_1',
        publicId: 'logo',
      });

      expect(result.url).toBe(
        'https://res.cloudinary.com/tany-fake/image/upload/v1/tany/brands/biz_1/logo.png',
      );
      expect(result.publicId).toBe('tany/brands/biz_1/logo');
      expect(result.format).toBe('png');
      expect(result.bytes).toBe(buffer.length);
      expect(storage.uploadedFiles).toHaveLength(1);
    });

    it('clears stored uploads', async () => {
      const storage = new FakeStorageService();
      await storage.upload({
        buffer: Buffer.from('test'),
        mimetype: 'image/jpeg',
        folder: 'test',
        publicId: 'test',
      });

      expect(storage.uploadedFiles).toHaveLength(1);
      storage.clear();
      expect(storage.uploadedFiles).toHaveLength(0);
    });
  });

  describe('resolveStorageService', () => {
    it('returns FakeStorageService in test environment', () => {
      const service = resolveStorageService();
      expect(service).toBeInstanceOf(FakeStorageService);
    });
  });
});
