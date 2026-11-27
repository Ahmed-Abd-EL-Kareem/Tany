import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getWalletClient,
  setWalletClientForTesting,
  UnavailableWalletClient,
  FakeWalletClient,
} from '@/modules/wallet/index.js';
import {
  resolveStorageService,
  DisabledStorageService,
  FakeStorageService,
} from '@/platform/storage.js';
import { AppError } from '@/platform/errors.js';

describe('Production Provider Guards (TNY-010, TNY-011 - Gate G4.1)', () => {
  const originalEnv = process.env.NODE_ENV;
  const originalIssuer = process.env.GOOGLE_WALLET_ISSUER_ID;
  const originalCloudName = process.env.CLOUDINARY_CLOUD_NAME;

  beforeEach(() => {
    setWalletClientForTesting(null);
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    if (originalIssuer !== undefined) {
      process.env.GOOGLE_WALLET_ISSUER_ID = originalIssuer;
    } else {
      delete process.env.GOOGLE_WALLET_ISSUER_ID;
    }
    if (originalCloudName !== undefined) {
      process.env.CLOUDINARY_CLOUD_NAME = originalCloudName;
    } else {
      delete process.env.CLOUDINARY_CLOUD_NAME;
    }
    setWalletClientForTesting(null);
    vi.restoreAllMocks();
  });

  describe('Google Wallet Provider Isolation', () => {
    it('returns FakeWalletClient in test or unconfigured dev environments', () => {
      process.env.NODE_ENV = 'test';
      const client = getWalletClient();
      expect(client).toBeInstanceOf(FakeWalletClient);
    });

    it('returns UnavailableWalletClient in production when credentials are unconfigured or invalid', async () => {
      process.env.NODE_ENV = 'production';
      process.env.GOOGLE_WALLET_ISSUER_ID = ''; // simulate unconfigured in prod
      const client = getWalletClient();
      expect(client).toBeInstanceOf(UnavailableWalletClient);

      await expect(
        client.createOrUpdateClass({
          id: 'test.class',
          issuerName: 'Tany',
          programName: 'Rewards',
          hexBackgroundColor: '#000000',
        }),
      ).rejects.toThrowError(AppError);

      await expect(
        client.createOrUpdateClass({
          id: 'test.class',
          issuerName: 'Tany',
          programName: 'Rewards',
          hexBackgroundColor: '#000000',
        }),
      ).rejects.toMatchObject({ statusCode: 503, code: 'WALLET_UNAVAILABLE' });

      await expect(client.generateSaveLink({})).rejects.toMatchObject({
        statusCode: 503,
        code: 'WALLET_UNAVAILABLE',
      });
    });
  });

  describe('Storage Service Provider Isolation', () => {
    it('returns FakeStorageService in test environment', () => {
      process.env.NODE_ENV = 'test';
      const storage = resolveStorageService();
      expect(storage).toBeInstanceOf(FakeStorageService);
    });

    it('returns DisabledStorageService in production when Cloudinary is not configured', async () => {
      process.env.NODE_ENV = 'production';
      process.env.CLOUDINARY_CLOUD_NAME = ''; // simulate unconfigured in prod

      const storage = resolveStorageService();
      expect(storage).toBeInstanceOf(DisabledStorageService);

      await expect(
        storage.upload({
          buffer: Buffer.from('image_bytes'),
          mimetype: 'image/png',
          folder: 'logos',
        }),
      ).rejects.toMatchObject({ statusCode: 503, code: 'STORAGE_UNAVAILABLE' });
    });
  });
});
