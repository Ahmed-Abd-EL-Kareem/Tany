import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createGetPublicBrandHandler } from '@/modules/brand/controller.js';
import { BrandService } from '@/modules/brand/service.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { NotFoundError } from '@/platform/errors.js';
import type { PublicBrandDto } from '@/modules/brand/schemas.js';

describe('Public Brand Route - GET /api/v1/public/brand/:slug', () => {
  const mockPublicBrand: PublicBrandDto = {
    name: 'Al-Aseel Cafe',
    slug: 'al-aseel-cafe',
    primaryColor: '#18181B',
    secondaryColor: '#71717A',
    accentColor: '#0284C7',
    backgroundColor: '#FFFFFF',
    textColor: '#09090B',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: 'https://res.cloudinary.com/tany/logo.png',
    logoDarkUrl: null,
    faviconUrl: 'https://res.cloudinary.com/tany/favicon.ico',
    themeTokens: {
      primary: '#18181B',
      primaryForeground: '#FFFFFF',
      radiusValue: '8px',
    },
    version: 3,
  };

  function createTestApp(brandService: BrandService) {
    const app = express();
    app.use(express.json());

    app.get('/api/v1/public/brand/:slug', createGetPublicBrandHandler(brandService));
    app.use(errorHandler);
    return app;
  }

  it('returns 200 OK with public-safe brand data without requiring authentication', async () => {
    const serviceMock = {
      getPublicBrandBySlug: vi.fn().mockResolvedValue(mockPublicBrand),
    } as unknown as BrandService;

    const app = createTestApp(serviceMock);
    const res = await request(app).get('/api/v1/public/brand/al-aseel-cafe');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(mockPublicBrand);
    expect(serviceMock.getPublicBrandBySlug).toHaveBeenCalledWith('al-aseel-cafe');

    // Verify ZERO private fields exposed
    const bodyStr = JSON.stringify(res.body);
    expect(bodyStr).not.toContain('businessId');
    expect(bodyStr).not.toContain('createdAt');
    expect(bodyStr).not.toContain('updatedAt');
  });

  it('returns 404 NOT_FOUND when slug does not exist', async () => {
    const serviceMock = {
      getPublicBrandBySlug: vi.fn().mockRejectedValue(new NotFoundError('Business not found')),
    } as unknown as BrandService;

    const app = createTestApp(serviceMock);
    const res = await request(app).get('/api/v1/public/brand/unknown-shop');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toContain('Business not found');
  });

  it('returns 404 NOT_FOUND when business is inactive/suspended', async () => {
    const serviceMock = {
      getPublicBrandBySlug: vi.fn().mockRejectedValue(new NotFoundError('Business not found')),
    } as unknown as BrandService;

    const app = createTestApp(serviceMock);
    const res = await request(app).get('/api/v1/public/brand/suspended-shop');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
