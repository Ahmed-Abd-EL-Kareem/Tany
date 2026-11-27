import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createGetBrandHandler,
  createUpdateBrandHandler,
  createUploadBrandAssetHandler,
  handleSingleUpload,
} from '@/modules/brand/controller.js';
import { updateBrandSchema } from '@/modules/brand/schemas.js';
import { BrandService } from '@/modules/brand/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { BadRequestError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Brand Controller & Routes', () => {
  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Ahmed Owner',
    email: 'owner@alaseel.eg',
    emailVerified: true,
    image: null,
    role: 'user',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockSession: schema.Session = {
    id: 'sess_1',
    token: 'tok_1',
    userId: 'usr_owner_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBrand: BusinessBrand = {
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
    themeTokens: {},
    version: 1,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  function createMockAuth(sessionData: { user: schema.User; session: schema.Session } | null) {
    return {
      api: {
        getSession: vi.fn().mockResolvedValue(sessionData),
      },
    } as unknown as Auth;
  }

  function createMockDb(role: string | null = 'owner') {
    return {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation((table: unknown) => ({
          where: vi.fn().mockImplementation(() => {
            if (table === schema.member) {
              return {
                limit: vi.fn().mockResolvedValue(role ? [{ role }] : []),
              };
            }
            if (table === schema.businesses) {
              return {
                limit: vi
                  .fn()
                  .mockResolvedValue([
                    { id: 'biz_cafe_1', status: 'active', timezone: 'Africa/Cairo' },
                  ]),
              };
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([{ isActive: true, branchIds: ['brn_1'] }]),
              };
            }
            if (table === schema.branches) {
              return Promise.resolve([{ id: 'brn_1' }]);
            }
            return {
              limit: vi.fn().mockResolvedValue([]),
            };
          }),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;
  }

  function createTestApp(
    authMock: Auth,
    dbMock: PostgresJsDatabase<typeof schema>,
    brandService: BrandService,
  ) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/brand',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      createGetBrandHandler(brandService),
    );

    app.put(
      '/api/v1/brand',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner'),
      validateBody(updateBrandSchema),
      createUpdateBrandHandler(brandService),
    );

    app.post(
      '/api/v1/brand/logo',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner'),
      handleSingleUpload('file'),
      createUploadBrandAssetHandler(brandService),
    );

    app.use(errorHandler);
    return app;
  }

  describe('GET /api/v1/brand', () => {
    it('returns 200 OK with brand details for owner', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/brand');

      expect(res.status).toBe(200);
      expect(res.body.data.primaryColor).toBe('#18181B');
      expect(res.body.data.fontKey).toBe('cairo');
    });

    it('returns 200 OK for manager role', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const serviceMock = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/brand');

      expect(res.status).toBe(200);
    });

    it('returns 200 OK for employee role', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('employee');
      const serviceMock = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/brand');

      expect(res.status).toBe(200);
    });

    it('returns 401 UNAUTHORIZED when unauthenticated', async () => {
      const authMock = createMockAuth(null);
      const dbMock = createMockDb(null);
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).get('/api/v1/brand');

      expect(res.status).toBe(401);
    });
  });

  describe('PUT /api/v1/brand', () => {
    it('returns 200 OK with updated brand for owner', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const updated = { ...mockBrand, primaryColor: '#0F172A', version: 2 };
      const serviceMock = {
        updateBrand: vi.fn().mockResolvedValue(updated),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).put('/api/v1/brand').send({
        primaryColor: '#0F172A',
        backgroundColor: '#FFFFFF',
        textColor: '#09090B',
        radius: 'md',
        fontKey: 'cairo',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.primaryColor).toBe('#0F172A');
      expect(res.body.data.version).toBe(2);
    });

    it('blocks manager from updating brand with 403 FORBIDDEN', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).put('/api/v1/brand').send({
        primaryColor: '#0F172A',
      });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 400 BAD_REQUEST on invalid hex format', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).put('/api/v1/brand').send({
        primaryColor: 'not-a-hex',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST on unsupported font key', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).put('/api/v1/brand').send({
        primaryColor: '#000000',
        fontKey: 'comic-sans',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 400 BAD_REQUEST when WCAG contrast check fails', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        updateBrand: vi
          .fn()
          .mockRejectedValue(new BadRequestError('WCAG contrast requirement failed: 1.2:1')),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).put('/api/v1/brand').send({
        primaryColor: '#000000',
        backgroundColor: '#FFFFFF',
        textColor: '#FFFFFF', // white on white
      });

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('WCAG contrast requirement failed');
    });
  });

  describe('POST /api/v1/brand/logo', () => {
    const validPngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    it('returns 200 OK and updated brand when owner uploads valid PNG', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const updatedBrand = {
        ...mockBrand,
        logoUrl: 'https://res.cloudinary.com/tany/logo_new.png',
        version: 2,
      };
      const serviceMock = {
        uploadAsset: vi.fn().mockResolvedValue(updatedBrand),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .attach('file', validPngBuffer, 'logo.png')
        .field('assetType', 'logo');

      expect(res.status).toBe(200);
      expect(res.body.data.logoUrl).toBe('https://res.cloudinary.com/tany/logo_new.png');
      expect(res.body.data.version).toBe(2);
      expect(serviceMock.uploadAsset).toHaveBeenCalled();
    });

    it('returns 400 BAD_REQUEST when no file is uploaded', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app).post('/api/v1/brand/logo');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('Upload file is required');
    });

    it('returns 400 BAD_REQUEST when SVG file is uploaded', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const serviceMock = {
        uploadAsset: vi
          .fn()
          .mockRejectedValue(
            new BadRequestError('SVG images are not allowed for security reasons'),
          ),
      } as unknown as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .attach('file', Buffer.from('<svg></svg>'), 'logo.svg');

      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('SVG images are not allowed');
    });

    it('returns 403 FORBIDDEN when manager tries to upload brand assets', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .attach('file', validPngBuffer, 'logo.png');

      expect(res.status).toBe(403);
    });

    it('returns 401 UNAUTHORIZED when unauthenticated', async () => {
      const authMock = createMockAuth(null);
      const dbMock = createMockDb(null);
      const serviceMock = {} as BrandService;

      const app = createTestApp(authMock, dbMock, serviceMock);
      const res = await request(app)
        .post('/api/v1/brand/logo')
        .attach('file', validPngBuffer, 'logo.png');

      expect(res.status).toBe(401);
    });
  });

  describe('OpenAPI Integration', () => {
    it('registers brand routes in OpenAPI specification', async () => {
      await import('@/modules/brand/openapi.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/brand']).toBeDefined();
      expect(doc.paths['/api/v1/brand']?.get?.summary).toBe('Get Brand Settings');
      expect(doc.paths['/api/v1/brand']?.put?.summary).toBe('Update Brand Settings');
      expect(doc.paths['/api/v1/brand/logo']?.post?.summary).toBe('Upload Brand Logo or Favicon');
      expect(doc.paths['/api/v1/public/brand/{slug}']?.get?.summary).toBe(
        'Get Public Brand by Shop Slug',
      );
    });
  });
});
