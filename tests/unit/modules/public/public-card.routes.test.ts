import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '@/middleware/error-handler.js';
import { createGetPublicCardHandler } from '@/modules/public/controller.js';
import { PublicJoinService, type PublicCardResult } from '@/modules/public/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError } from '@/platform/errors.js';
import type { ThemeTokens } from '@/modules/brand/index.js';

describe('Public Card Controller & Route (GET /api/v1/public/cards/:publicId)', () => {
  const validPublicId = 'crd_0123456789abcdef0123456789abcdef0123';

  const mockCardResult: PublicCardResult = {
    card: {
      publicId: validPublicId,
      stamps: 4,
      rewardsAvailable: 1,
      lastVisitAt: new Date('2026-11-19T10:00:00.000Z'),
    },
    program: {
      name: 'برنامج قهوة الصباح',
      slug: 'morning-coffee',
      type: 'stamps',
      stampsRequired: 10,
      rewardText: 'مشروب مجاني',
      design: { primaryColor: '#3B82F6', icon: 'coffee' },
      status: 'published',
    },
    brand: {
      id: 'brd_1',
      businessId: 'biz_cafe_1',
      primaryColor: '#18181B',
      secondaryColor: '#71717A',
      accentColor: '#0284C7',
      backgroundColor: '#FFFFFF',
      textColor: '#09090B',
      radius: 'md',
      fontKey: 'cairo',
      logoUrl: 'https://cdn.tany.app/logos/cafe.png',
      logoDarkUrl: null,
      faviconUrl: null,
      themeTokens: {} as unknown as ThemeTokens,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    customer: {
      name: 'أحمد محمود',
    },
  };

  const createTestApp = (serviceMock: Partial<PublicJoinService>) => {
    const app = express();
    app.use(express.json());
    app.get(
      '/api/v1/public/cards/:publicId',
      createGetPublicCardHandler(serviceMock as PublicJoinService),
    );
    app.use(errorHandler);
    return app;
  };

  it('returns 200 OK with sanitized card, program, brand and customer name', async () => {
    const mockService = {
      getPublicCard: vi.fn().mockResolvedValue(mockCardResult),
    };

    const app = createTestApp(mockService);

    const res = await request(app).get(`/api/v1/public/cards/${validPublicId}`).expect(200);

    expect(res.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
    expect(res.body.data.card.publicId).toBe(validPublicId);
    expect(res.body.data.card.stamps).toBe(4);
    expect(res.body.data.card.rewardsAvailable).toBe(1);
    expect(res.body.data.program.name).toBe('برنامج قهوة الصباح');
    expect(res.body.data.brand.primaryColor).toBe('#18181B');
    expect(res.body.data.customer.name).toBe('أحمد محمود');

    // Strict privacy verification: Ensure no sensitive customer or token data leaked
    expect(res.body.data.customer.phone).toBeUndefined();
    expect(res.body.data.customer.id).toBeUndefined();
    expect(res.body.data.card.cardTokenHash).toBeUndefined();
    expect(res.body.data.card.cardToken).toBeUndefined();
    expect(res.body.data.card.id).toBeUndefined();
    expect(res.body.data.card.businessId).toBeUndefined();

    expect(mockService.getPublicCard).toHaveBeenCalledWith(validPublicId);
  });

  it('rejects malformed public IDs with 400 Bad Request before database access', async () => {
    const mockService = {
      getPublicCard: vi.fn(),
    };

    const app = createTestApp(mockService);

    // Too short
    await request(app).get('/api/v1/public/cards/crd_123').expect(400);

    // Wrong prefix
    await request(app)
      .get('/api/v1/public/cards/tok_0123456789abcdef0123456789abcdef0123')
      .expect(400);

    // Uppercase hex
    await request(app)
      .get('/api/v1/public/cards/crd_0123456789ABCDEF0123456789ABCDEF0123')
      .expect(400);

    // Non-hex
    await request(app)
      .get('/api/v1/public/cards/crd_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz')
      .expect(400);

    expect(mockService.getPublicCard).not.toHaveBeenCalled();
  });

  it('returns 404 Not Found when publicId is not found', async () => {
    const mockService = {
      getPublicCard: vi.fn().mockRejectedValue(new NotFoundError('Card not found')),
    };

    const app = createTestApp(mockService);

    const res = await request(app).get(`/api/v1/public/cards/${validPublicId}`).expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toBe('Card not found');
  });

  it('registers GET /api/v1/public/cards/{publicId} in OpenAPI spec', async () => {
    await import('@/modules/public/openapi.js');
    const spec = buildOpenApiDocument();
    const endpoint = spec.paths?.['/api/v1/public/cards/{publicId}']?.get;

    expect(endpoint).toBeDefined();
    expect(endpoint?.summary).toBe('Get Public Browser Fallback Card Details');
    expect(endpoint?.responses?.['200']).toBeDefined();
    expect(endpoint?.responses?.['400']).toBeDefined();
    expect(endpoint?.responses?.['404']).toBeDefined();
  });
});
