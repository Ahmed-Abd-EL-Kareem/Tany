import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createListProgramsHandler,
  createGetProgramHandler,
  createCreateProgramHandler,
  createUpdateProgramHandler,
  createPublishProgramHandler,
  createArchiveProgramHandler,
  createGetProgramQrHandler,
} from '@/modules/programs/controller.js';
import { createProgramSchema, updateProgramSchema } from '@/modules/programs/schemas.js';
import { ProgramsService } from '@/modules/programs/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError, BadRequestError, ConflictError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { Program } from '@/db/schema/programs.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Programs Controller & Routes', () => {
  const mockUser: schema.User = {
    id: 'usr_1',
    name: 'Tarek Test',
    email: 'tarek@alaseel.eg',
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
    userId: 'usr_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockProgram: Program = {
    id: 'prg_1',
    businessId: 'biz_cafe_1',
    name: 'برنامج الولاء',
    slug: 'loyalty-program',
    type: 'stamps',
    stampsRequired: 10,
    rewardText: 'مشروب مجاني',
    status: 'draft',
    design: { primaryColor: '#3B82F6', icon: 'coffee' },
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
    programsService: ProgramsService,
  ) {
    const app = express();
    app.use(express.json());

    app.get(
      '/api/v1/programs',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createListProgramsHandler(programsService),
    );

    app.post(
      '/api/v1/programs',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(createProgramSchema),
      createCreateProgramHandler(programsService),
    );

    app.get(
      '/api/v1/programs/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createGetProgramHandler(programsService),
    );

    app.get(
      '/api/v1/programs/:id/qr',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createGetProgramQrHandler(programsService),
    );

    app.patch(
      '/api/v1/programs/:id',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      validateBody(updateProgramSchema),
      createUpdateProgramHandler(programsService),
    );

    app.post(
      '/api/v1/programs/:id/publish',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createPublishProgramHandler(programsService),
    );

    app.post(
      '/api/v1/programs/:id/archive',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager'),
      createArchiveProgramHandler(programsService),
    );

    app.use(errorHandler);
    return app;
  }

  describe('Authentication & Authorization', () => {
    it('returns 401 when no session is present', async () => {
      const authMock = createMockAuth(null);
      const dbMock = createMockDb('owner');
      const service = {} as ProgramsService;

      const app = createTestApp(authMock, dbMock, service);
      const res = await request(app).get('/api/v1/programs');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 when user is an employee', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('employee');
      const service = {} as ProgramsService;

      const app = createTestApp(authMock, dbMock, service);
      const res = await request(app).get('/api/v1/programs');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('GET /api/v1/programs', () => {
    it('returns 200 with paginated list for owner', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        listPrograms: vi.fn().mockResolvedValue({
          data: [mockProgram],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs?page=1&limit=20');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.meta.total).toBe(1);
    });
  });

  describe('POST /api/v1/programs', () => {
    it('returns 201 with created program for valid input', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        createProgram: vi.fn().mockResolvedValue(mockProgram),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app)
        .post('/api/v1/programs')
        .send({
          name: 'برنامج قهوة الصباح',
          stampsRequired: 10,
          rewardText: 'كوب قهوة مجاني',
          design: {
            primaryColor: '#3B82F6',
            icon: 'coffee',
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.data.id).toBe('prg_1');
    });

    it('returns 400 when stampsRequired is missing or invalid', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {} as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).post('/api/v1/programs').send({
        name: 'برنامج قهوة الصباح',
        stampsRequired: 1, // min is 2
        rewardText: 'كوب قهوة مجاني',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 409 when slug conflict occurs', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        createProgram: vi.fn().mockRejectedValue(new ConflictError('Slug already exists')),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).post('/api/v1/programs').send({
        name: 'برنامج قهوة الصباح',
        slug: 'existing-slug',
        stampsRequired: 5,
        rewardText: 'كوب قهوة مجاني',
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });
  });

  describe('GET /api/v1/programs/:id', () => {
    it('returns 200 with program details', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const mockService = {
        getProgram: vi.fn().mockResolvedValue(mockProgram),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs/prg_1');

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('برنامج الولاء');
    });

    it('returns 404 when program is not found', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        getProgram: vi.fn().mockRejectedValue(new NotFoundError('Program not found')),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs/prg_missing');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /api/v1/programs/:id', () => {
    it('returns 200 with updated program', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        updateProgram: vi.fn().mockResolvedValue({ ...mockProgram, name: 'اسم جديد' }),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).patch('/api/v1/programs/prg_1').send({ name: 'اسم جديد' });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('اسم جديد');
    });

    it('returns 400 when service throws BadRequestError', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        updateProgram: vi
          .fn()
          .mockRejectedValue(new BadRequestError('Cannot update an archived program')),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).patch('/api/v1/programs/prg_1').send({ name: 'اسم جديد' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('POST /api/v1/programs/:id/publish', () => {
    it('returns 200 with published program', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        publishProgram: vi.fn().mockResolvedValue({ ...mockProgram, status: 'published' }),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).post('/api/v1/programs/prg_1/publish');

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('published');
    });
  });

  describe('POST /api/v1/programs/:id/archive', () => {
    it('returns 200 with archived program', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        archiveProgram: vi.fn().mockResolvedValue({ ...mockProgram, status: 'archived' }),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).post('/api/v1/programs/prg_1/archive');

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('archived');
    });
  });

  describe('GET /api/v1/programs/:id/qr', () => {
    it('returns 200 with image/png by default', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]);
      const mockService = {
        generateJoinQr: vi.fn().mockResolvedValue({
          program: mockProgram,
          qr: { format: 'png', mimeType: 'image/png', data: pngBuffer },
          joinUrl: 'http://localhost:3000/join/loyalty-program',
          filename: 'qr-loyalty-program.png',
        }),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs/prg_1/qr');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['content-disposition']).toContain(
        'inline; filename="qr-loyalty-program.png"',
      );
      expect(res.body).toEqual(pngBuffer);
    });

    it('returns 200 with image/svg+xml and attachment disposition when requested', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('manager');
      const svgString = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
      const mockService = {
        generateJoinQr: vi.fn().mockResolvedValue({
          program: mockProgram,
          qr: { format: 'svg', mimeType: 'image/svg+xml', data: svgString },
          joinUrl: 'http://localhost:3000/join/loyalty-program',
          filename: 'qr-loyalty-program.svg',
        }),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs/prg_1/qr?format=svg&download=true');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('image/svg+xml');
      expect(res.headers['content-disposition']).toContain(
        'attachment; filename="qr-loyalty-program.svg"',
      );
      const responseBody = res.text || res.body.toString('utf-8');
      expect(responseBody).toBe(svgString);
    });

    it('returns 400 when program is archived', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        generateJoinQr: vi
          .fn()
          .mockRejectedValue(
            new BadRequestError('Cannot generate QR code for an archived program'),
          ),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs/prg_1/qr');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('returns 404 when program is not found or foreign tenant', async () => {
      const authMock = createMockAuth({ user: mockUser, session: mockSession });
      const dbMock = createMockDb('owner');
      const mockService = {
        generateJoinQr: vi.fn().mockRejectedValue(new NotFoundError('Program not found')),
      } as unknown as ProgramsService;

      const app = createTestApp(authMock, dbMock, mockService);
      const res = await request(app).get('/api/v1/programs/prg_foreign/qr');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('OpenAPI Spec Coverage', () => {
    it('registers all programs routes in the OpenAPI document', async () => {
      await import('@/modules/programs/openapi.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/programs']).toBeDefined();
      expect(doc.paths['/api/v1/programs']?.get).toBeDefined();
      expect(doc.paths['/api/v1/programs']?.post).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}']).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}']?.get).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}']?.patch).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}/qr']).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}/qr']?.get).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}/publish']?.post).toBeDefined();
      expect(doc.paths['/api/v1/programs/{id}/archive']?.post).toBeDefined();
    });
  });
});
