import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { walletRouter } from '@/modules/wallet/routes.js';
import { walletService } from '@/modules/wallet/service.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { NotFoundError } from '@/platform/errors.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';

describe('Wallet HTTP Routes (Step 5.3)', () => {
  let app: express.Express;
  const validPublicId = 'crd_0123456789abcdef0123456789abcdef0123';
  const mockSaveUrl = 'https://pay.google.com/gp/v/save/mock-jwt-token-xyz';

  beforeEach(() => {
    vi.restoreAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api/v1', walletRouter);
    app.use(errorHandler);
  });

  describe('GET /api/v1/public/cards/:publicId/google-wallet', () => {
    it('returns 200 OK with saveUrl for a valid card', async () => {
      vi.spyOn(walletService, 'getOrCreateCardSaveLink').mockResolvedValue({
        saveUrl: mockSaveUrl,
      });

      const res = await request(app)
        .get(`/api/v1/public/cards/${validPublicId}/google-wallet`)
        .expect(200);

      expect(res.body).toEqual({
        data: {
          saveUrl: mockSaveUrl,
        },
      });
      expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
    });

    it('redirects to Google Wallet when redirect=true query parameter is passed', async () => {
      vi.spyOn(walletService, 'getOrCreateCardSaveLink').mockResolvedValue({
        saveUrl: mockSaveUrl,
      });

      const res = await request(app)
        .get(`/api/v1/public/cards/${validPublicId}/google-wallet?redirect=true`)
        .expect(302);

      expect(res.headers.location).toBe(mockSaveUrl);
    });

    it('returns 400 Bad Request when publicId is malformed', async () => {
      const res = await request(app)
        .get('/api/v1/public/cards/invalid-public-id/google-wallet')
        .expect(400);

      expect(res.body.error).toBeDefined();
    });

    it('returns 404 Not Found when card does not exist', async () => {
      vi.spyOn(walletService, 'getOrCreateCardSaveLink').mockRejectedValue(
        new NotFoundError('Card not found'),
      );

      const res = await request(app)
        .get(`/api/v1/public/cards/${validPublicId}/google-wallet`)
        .expect(404);

      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('OpenAPI Integration', () => {
    it('registers the Google Wallet save link route in the OpenAPI document', async () => {
      await import('@/modules/wallet/openapi.js');
      const doc = buildOpenApiDocument();
      const pathItem = doc.paths['/api/v1/public/cards/{publicId}/google-wallet'];

      expect(pathItem).toBeDefined();
      expect(pathItem.get).toBeDefined();
      expect(pathItem.get?.summary).toBe('Generate Save to Google Wallet Link');
      expect(pathItem.get?.tags).toContain('Wallet');
    });
  });
});
