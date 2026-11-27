import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import crypto from 'node:crypto';
import { verifyCallbackSignature, googleCallbackBodySchema } from '@/modules/wallet/callback.js';
import { walletRouter } from '@/modules/wallet/routes.js';
import { walletService } from '@/modules/wallet/service.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { resetConfig } from '@/config/env.js';

describe('Google Wallet Callbacks (Step 5.5)', () => {
  const secret = 'super-secret-test-callback-key-12345';
  const objectId = '3388000000023247971.tany_dev_crd_test';

  describe('verifyCallbackSignature', () => {
    const payload = { eventType: 'save', objectId };

    it('verifies exact bearer token match', () => {
      expect(verifyCallbackSignature(`Bearer ${secret}`, payload, secret)).toBe(true);
      expect(verifyCallbackSignature(secret, payload, secret)).toBe(true);
    });

    it('verifies HMAC-SHA256 signature', () => {
      const hmac = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(payload))
        .digest('hex');

      expect(verifyCallbackSignature(hmac, payload, secret)).toBe(true);
      expect(verifyCallbackSignature(`sha256=${hmac}`, payload, secret)).toBe(true);
    });

    it('rejects tampered or mismatched signature', () => {
      const wrongSecret = 'wrong-secret-key-000000000000000000';
      const hmac = crypto
        .createHmac('sha256', wrongSecret)
        .update(JSON.stringify(payload))
        .digest('hex');

      expect(verifyCallbackSignature(hmac, payload, secret)).toBe(false);
      expect(verifyCallbackSignature('invalid-sig', payload, secret)).toBe(false);
    });

    it('returns false for missing, non-string, or empty headers', () => {
      expect(verifyCallbackSignature(undefined, payload, secret)).toBe(false);
      expect(verifyCallbackSignature('', payload, secret)).toBe(false);
      expect(verifyCallbackSignature('Bearer ', payload, secret)).toBe(false);
    });
  });

  describe('googleCallbackBodySchema', () => {
    it('accepts valid save event', () => {
      const parsed = googleCallbackBodySchema.safeParse({
        eventType: 'save',
        objectId,
      });
      expect(parsed.success).toBe(true);
    });

    it('accepts valid del and delete events', () => {
      expect(
        googleCallbackBodySchema.safeParse({
          eventType: 'del',
          objectId,
        }).success,
      ).toBe(true);

      expect(
        googleCallbackBodySchema.safeParse({
          eventType: 'delete',
          objectId,
        }).success,
      ).toBe(true);
    });

    it('rejects unknown event type or missing objectId', () => {
      expect(
        googleCallbackBodySchema.safeParse({
          eventType: 'unknown_event',
          objectId,
        }).success,
      ).toBe(false);

      expect(
        googleCallbackBodySchema.safeParse({
          eventType: 'save',
          objectId: '',
        }).success,
      ).toBe(false);
    });
  });

  describe('POST /api/v1/google/callback HTTP Route', () => {
    let app: express.Express;

    beforeEach(() => {
      vi.restoreAllMocks();
      resetConfig();
      process.env.GOOGLE_WALLET_CALLBACK_SECRET = secret;
      app = express();
      app.use(express.json());
      app.use('/api/v1', walletRouter);
      app.use(errorHandler);
    });

    afterEach(() => {
      delete process.env.GOOGLE_WALLET_CALLBACK_SECRET;
      resetConfig();
    });

    it('returns 401 Unauthorized when signature is missing', async () => {
      const res = await request(app)
        .post('/api/v1/google/callback')
        .send({ eventType: 'save', objectId })
        .expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 Unauthorized when signature is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('x-goog-signature', 'invalid-signature')
        .send({ eventType: 'save', objectId })
        .expect(401);

      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 400 Bad Request when body is invalid', async () => {
      const payload = { eventType: 'invalid_event' };
      const hmac = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(payload))
        .digest('hex');

      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('x-goog-signature', hmac)
        .send(payload)
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('processes save callback and updates state with 200 OK', async () => {
      const payload = { eventType: 'save', objectId };
      const hmac = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(payload))
        .digest('hex');

      vi.spyOn(walletService, 'handleWalletCallback').mockResolvedValue({
        received: true,
        eventType: 'save',
        objectId,
      });

      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('x-goog-signature', hmac)
        .send(payload)
        .expect(200);

      expect(res.body).toEqual({
        data: {
          received: true,
          eventType: 'save',
          objectId,
        },
      });
      expect(walletService.handleWalletCallback).toHaveBeenCalledWith(payload);
    });

    it('accepts Bearer token in authorization header', async () => {
      const payload = { eventType: 'del', objectId };

      vi.spyOn(walletService, 'handleWalletCallback').mockResolvedValue({
        received: true,
        eventType: 'del',
        objectId,
      });

      const res = await request(app)
        .post('/api/v1/google/callback')
        .set('authorization', `Bearer ${secret}`)
        .send(payload)
        .expect(200);

      expect(res.body.data.eventType).toBe('del');
      expect(walletService.handleWalletCallback).toHaveBeenCalledWith(payload);
    });
  });

  describe('OpenAPI Integration for Callbacks', () => {
    it('registers POST /api/v1/google/callback in the OpenAPI document', async () => {
      await import('@/modules/wallet/openapi.js');
      const doc = buildOpenApiDocument();
      const pathItem = doc.paths['/api/v1/google/callback'];

      expect(pathItem).toBeDefined();
      expect(pathItem.post).toBeDefined();
      expect(pathItem.post?.summary).toBe('Google Wallet Pass Event Callback');
      expect(pathItem.post?.tags).toContain('Wallet');
    });
  });
});
