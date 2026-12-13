import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '@/middleware/error-handler.js';
import { validateBody } from '@/middleware/validate.js';
import { createUpdatePublicCardConsentHandler } from '@/modules/public/controller.js';
import { updateConsentBodySchema } from '@/modules/public/schemas.js';
import { PublicJoinService } from '@/modules/public/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError, BusinessSuspendedError } from '@/platform/errors.js';

describe('Public Card Consent Route (PATCH /api/v1/public/cards/:publicId/consent)', () => {
  const validPublicId = 'crd_0123456789abcdef0123456789abcdef0123';

  const createTestApp = (serviceMock: Partial<PublicJoinService>) => {
    const app = express();
    app.use(express.json());
    app.patch(
      '/api/v1/public/cards/:publicId/consent',
      validateBody(updateConsentBodySchema),
      createUpdatePublicCardConsentHandler(serviceMock as PublicJoinService),
    );
    app.use(errorHandler);
    return app;
  };

  it('updates consent successfully for customer opting in (200 OK)', async () => {
    const mockService = {
      updateCardConsent: vi.fn().mockResolvedValue({
        success: true,
        marketingConsent: true,
        consentAt: new Date('2026-11-22T07:00:00.000Z'),
        privacyPolicyVersion: '2026-11-v1',
        consentTextVersion: '2026-11-v1',
      }),
    };

    const app = createTestApp(mockService);

    const res = await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({ marketingConsent: true, source: 'card_page' })
      .expect(200);

    expect(res.body.data.success).toBe(true);
    expect(res.body.data.marketingConsent).toBe(true);
    expect(res.body.data.consentAt).toBeDefined();
    expect(mockService.updateCardConsent).toHaveBeenCalledWith(
      validPublicId,
      expect.objectContaining({
        marketingConsent: true,
        source: 'card_page',
      }),
    );
  });

  it('updates consent successfully for customer opting out (200 OK)', async () => {
    const mockService = {
      updateCardConsent: vi.fn().mockResolvedValue({
        success: true,
        marketingConsent: false,
        consentAt: new Date('2026-11-22T07:00:00.000Z'),
        privacyPolicyVersion: '2026-11-v1',
        consentTextVersion: '2026-11-v1',
      }),
    };

    const app = createTestApp(mockService);

    const res = await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({ marketingConsent: false })
      .expect(200);

    expect(res.body.data.success).toBe(true);
    expect(res.body.data.marketingConsent).toBe(false);
    expect(mockService.updateCardConsent).toHaveBeenCalledWith(
      validPublicId,
      expect.objectContaining({
        marketingConsent: false,
      }),
    );
  });

  it('rejects with 400 Bad Request when marketingConsent is missing or invalid type', async () => {
    const mockService = {
      updateCardConsent: vi.fn(),
    };

    const app = createTestApp(mockService);

    // Missing field
    await request(app).patch(`/api/v1/public/cards/${validPublicId}/consent`).send({}).expect(400);

    // String instead of boolean
    await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({ marketingConsent: 'true' })
      .expect(400);

    expect(mockService.updateCardConsent).not.toHaveBeenCalled();
  });

  it('rejects with 400 Bad Request when publicId format is invalid', async () => {
    const mockService = {
      updateCardConsent: vi.fn(),
    };

    const app = createTestApp(mockService);

    await request(app)
      .patch('/api/v1/public/cards/invalid_public_id/consent')
      .send({ marketingConsent: true })
      .expect(400);

    expect(mockService.updateCardConsent).not.toHaveBeenCalled();
  });

  it('returns 404 Not Found when loyalty card does not exist', async () => {
    const mockService = {
      updateCardConsent: vi.fn().mockRejectedValue(new NotFoundError('Card not found')),
    };

    const app = createTestApp(mockService);

    const res = await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({ marketingConsent: true })
      .expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 403 Forbidden when business is suspended', async () => {
    const mockService = {
      updateCardConsent: vi.fn().mockRejectedValue(new BusinessSuspendedError()),
    };

    const app = createTestApp(mockService);

    const res = await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({ marketingConsent: true })
      .expect(403);

    expect(res.body.error.code).toBe('BUSINESS_SUSPENDED');
  });

  it('registers PATCH /api/v1/public/cards/{publicId}/consent in OpenAPI spec', async () => {
    await import('@/modules/public/openapi.js');
    const spec = buildOpenApiDocument();
    const endpoint = spec.paths?.['/api/v1/public/cards/{publicId}/consent']?.patch;

    expect(endpoint).toBeDefined();
    expect(endpoint?.summary).toBe('Update Customer Marketing Consent (Opt In / Opt Out)');
    expect(endpoint?.responses?.['200']).toBeDefined();
    expect(endpoint?.responses?.['400']).toBeDefined();
    expect(endpoint?.responses?.['404']).toBeDefined();
  });

  it('forwards explicit privacyPolicyVersion & consentTextVersion and rejects invalid formats (400)', async () => {
    const mockService = {
      updateCardConsent: vi.fn().mockResolvedValue({
        success: true,
        marketingConsent: true,
        consentAt: new Date('2026-11-22T07:00:00.000Z'),
        privacyPolicyVersion: '2026-12-v2',
        consentTextVersion: '2026-12-v2',
      }),
    };

    const app = createTestApp(mockService);

    const okRes = await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({
        marketingConsent: true,
        privacyPolicyVersion: '2026-12-v2',
        consentTextVersion: '2026-12-v2',
      })
      .expect(200);

    expect(okRes.body.data.privacyPolicyVersion).toBe('2026-12-v2');
    expect(okRes.body.data.consentTextVersion).toBe('2026-12-v2');
    expect(mockService.updateCardConsent).toHaveBeenCalledWith(
      validPublicId,
      expect.objectContaining({
        privacyPolicyVersion: '2026-12-v2',
        consentTextVersion: '2026-12-v2',
      }),
    );

    await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({
        marketingConsent: true,
        privacyPolicyVersion: 'invalid version with spaces!',
      })
      .expect(400);
  });

  it('forwards otpCode and verificationToken when provided for opt-in (SEC-04)', async () => {
    const mockService = {
      updateCardConsent: vi.fn().mockResolvedValue({
        success: true,
        marketingConsent: true,
        consentAt: new Date('2026-11-22T07:00:00.000Z'),
        privacyPolicyVersion: '2026-11-v1',
        consentTextVersion: '2026-11-v1',
      }),
    };

    const app = createTestApp(mockService);

    await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({
        marketingConsent: true,
        otpCode: '123456',
        verificationToken: 'ver_tok_abc',
      })
      .expect(200);

    expect(mockService.updateCardConsent).toHaveBeenCalledWith(
      validPublicId,
      expect.objectContaining({
        marketingConsent: true,
        otpCode: '123456',
        verificationToken: 'ver_tok_abc',
      }),
    );

    // Rejects malformed otpCode at schema validation layer
    await request(app)
      .patch(`/api/v1/public/cards/${validPublicId}/consent`)
      .send({
        marketingConsent: true,
        otpCode: 'abc',
      })
      .expect(400);
  });
});
