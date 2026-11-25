import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createGetPublicJoinProgramHandler,
  createPublicJoinHandler,
} from '@/modules/public/controller.js';
import { publicJoinBodySchema } from '@/modules/public/schemas.js';
import { PublicJoinService } from '@/modules/public/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError, BadRequestError } from '@/platform/errors.js';
import type { ThemeTokens } from '@/modules/brand/index.js';

describe('Public Join Controller & Routes', () => {
  const mockProgram = {
    id: 'prg_pub_1',
    businessId: 'biz_cafe_1',
    name: 'برنامج قهوة الصباح',
    slug: 'morning-coffee',
    type: 'stamps',
    stampsRequired: 10,
    rewardText: 'مشروب مجاني',
    status: 'published',
    design: { primaryColor: '#3B82F6', icon: 'coffee' },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBrand = {
    id: 'brd_1',
    businessId: 'biz_cafe_1',
    primaryColor: '#18181B',
    secondaryColor: '#71717A',
    accentColor: '#0284C7',
    backgroundColor: '#FFFFFF',
    textColor: '#09090B',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: null,
    logoDarkUrl: null,
    faviconUrl: null,
    themeTokens: {} as unknown as ThemeTokens,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockJoinResult = {
    card: {
      publicId: 'crd_pub_test_123',
      stamps: 0,
      rewardsAvailable: 0,
    },
    customer: {
      id: 'cst_test_123',
      name: 'أحمد محمود',
      phone: '+201012345678',
    },
    program: mockProgram,
    brand: mockBrand,
    isNewCard: true,
  };

  function createTestApp(publicJoinService: PublicJoinService) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/public/join/:programSlug',
      createGetPublicJoinProgramHandler(publicJoinService),
    );

    app.post(
      '/api/v1/public/join/:programSlug',
      validateBody(publicJoinBodySchema),
      createPublicJoinHandler(publicJoinService),
    );

    app.use(errorHandler);
    return app;
  }

  describe('GET /api/v1/public/join/:programSlug', () => {
    it('returns 200 with program details, brand, and active policy versions', async () => {
      const mockService = {
        getProgramJoinInfo: vi.fn().mockResolvedValue({
          program: mockProgram,
          brand: mockBrand,
          policy: {
            privacyPolicyVersion: '2026-11-v1',
            consentTextVersion: '2026-11-v1',
          },
        }),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);
      const res = await request(app).get('/api/v1/public/join/morning-coffee');

      expect(res.status).toBe(200);
      expect(res.body.data.program.id).toBe('prg_pub_1');
      expect(res.body.data.brand.businessId).toBe('biz_cafe_1');
      expect(res.body.data.policy).toEqual({
        privacyPolicyVersion: '2026-11-v1',
        consentTextVersion: '2026-11-v1',
      });
    });

    it('returns 404 when program does not exist', async () => {
      const mockService = {
        getProgramJoinInfo: vi.fn().mockRejectedValue(new NotFoundError('Program not found')),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);
      const res = await request(app).get('/api/v1/public/join/non-existent');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 400 when program is not published', async () => {
      const mockService = {
        getProgramJoinInfo: vi
          .fn()
          .mockRejectedValue(new BadRequestError('Program is not published and cannot be joined')),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);
      const res = await request(app).get('/api/v1/public/join/draft-program');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('forwards valid policy versions on join and rejects invalid version formats with 400', async () => {
      const mockService = {
        joinProgram: vi.fn().mockResolvedValue(mockJoinResult),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);

      await request(app)
        .post('/api/v1/public/join/morning-coffee')
        .send({
          name: 'أحمد محمود',
          phone: '01012345678',
          marketingConsent: true,
          privacyPolicyVersion: '2026-11-v2',
          consentTextVersion: '2026-11-v2',
        })
        .expect(201);

      expect(mockService.joinProgram).toHaveBeenCalledWith(
        'morning-coffee',
        expect.objectContaining({
          privacyPolicyVersion: '2026-11-v2',
          consentTextVersion: '2026-11-v2',
        }),
        expect.any(Object),
      );

      await request(app)
        .post('/api/v1/public/join/morning-coffee')
        .send({
          name: 'أحمد محمود',
          phone: '01012345678',
          privacyPolicyVersion: 'bad version!',
        })
        .expect(400);
    });
  });

  describe('POST /api/v1/public/join/:programSlug', () => {
    it('returns 201 with enrolled customer and card for valid input', async () => {
      const mockService = {
        joinProgram: vi.fn().mockResolvedValue(mockJoinResult),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);
      const res = await request(app).post('/api/v1/public/join/morning-coffee').send({
        name: 'أحمد محمود',
        phone: '01012345678',
        marketingConsent: true,
      });

      expect(res.status).toBe(201);
      expect(res.body.data.card.publicId).toBe('crd_pub_test_123');
      expect(res.body.data.customer.phone).toBe('+201012345678');
      expect(res.body.data.isNewCard).toBe(true);
    });

    it('returns 400 when name is too short', async () => {
      const mockService = {} as PublicJoinService;

      const app = createTestApp(mockService);
      const res = await request(app).post('/api/v1/public/join/morning-coffee').send({
        name: 'A', // min 2
        phone: '01012345678',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 when service throws BadRequestError on invalid phone or bot', async () => {
      const mockService = {
        joinProgram: vi.fn().mockRejectedValue(new BadRequestError('Bot submission detected')),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);
      const res = await request(app).post('/api/v1/public/join/morning-coffee').send({
        name: 'Bot',
        phone: '01012345678',
        website: 'http://spambot.com',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('forwards valid policy versions on join and rejects invalid version formats with 400', async () => {
      const mockService = {
        joinProgram: vi.fn().mockResolvedValue(mockJoinResult),
      } as unknown as PublicJoinService;

      const app = createTestApp(mockService);

      await request(app)
        .post('/api/v1/public/join/morning-coffee')
        .send({
          name: 'أحمد محمود',
          phone: '01012345678',
          marketingConsent: true,
          privacyPolicyVersion: '2026-11-v2',
          consentTextVersion: '2026-11-v2',
        })
        .expect(201);

      expect(mockService.joinProgram).toHaveBeenCalledWith(
        'morning-coffee',
        expect.objectContaining({
          privacyPolicyVersion: '2026-11-v2',
          consentTextVersion: '2026-11-v2',
        }),
        expect.any(Object),
      );

      await request(app)
        .post('/api/v1/public/join/morning-coffee')
        .send({
          name: 'أحمد محمود',
          phone: '01012345678',
          privacyPolicyVersion: 'bad version!',
        })
        .expect(400);
    });
  });

  describe('OpenAPI Spec Coverage', () => {
    it('registers public join routes in the OpenAPI document', async () => {
      await import('@/modules/public/openapi.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/public/join/{programSlug}']).toBeDefined();
      expect(doc.paths['/api/v1/public/join/{programSlug}']?.get).toBeDefined();
      expect(doc.paths['/api/v1/public/join/{programSlug}']?.post).toBeDefined();
    });
  });
});
