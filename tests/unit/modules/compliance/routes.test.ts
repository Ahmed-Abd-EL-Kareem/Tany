import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createPublicDataRequestHandler,
  createListPrivacyRequestsHandler,
  createHandlePrivacyRequestHandler,
} from '@/modules/compliance/controller.js';
import {
  publicDataRequestBodySchema,
  handlePrivacyRequestBodySchema,
  type PrivacyRequestDto,
} from '@/modules/compliance/schemas.js';
import type { ComplianceService } from '@/modules/compliance/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import '@/modules/compliance/openapi.js';

describe('Compliance Controller, Routes & OpenAPI (Step 9.1)', () => {
  const cardPublicId = 'crd_0123456789abcdef0123456789abcdef0123';

  const mockUser: schema.User = {
    id: 'usr_owner_1',
    name: 'Ahmed Owner',
    email: 'ahmed@cairoroasters.eg',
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

  const mockDto: PrivacyRequestDto = {
    id: 'prv_1',
    businessId: 'biz_cafe_1',
    customerId: 'cst_1',
    cardPublicId,
    type: 'export',
    status: 'pending',
    source: 'public_card',
    reason: 'Copy please',
    requestedBy: null,
    handledBy: null,
    completedAt: null,
    createdAt: new Date('2026-11-25T14:00:00.000Z'),
    updatedAt: new Date('2026-11-25T14:00:00.000Z'),
  };

  function buildTestApp(
    options: { role?: 'owner' | 'manager' | 'employee'; authenticated?: boolean } = {},
  ) {
    const { role = 'owner', authenticated = true } = options;
    const mockAuth = {
      api: {
        getSession: vi
          .fn()
          .mockResolvedValue(authenticated ? { user: mockUser, session: mockSession } : null),
      },
    } as unknown as Auth;

    const mockDb = {
      select: vi.fn().mockImplementation(() => ({
        from: vi.fn().mockImplementation((table: unknown) => ({
          where: vi.fn().mockImplementation(() => ({
            limit: vi.fn().mockImplementation(async () => {
              if (table === schema.member) {
                return [{ role }];
              }
              if (table === schema.businesses) {
                return [{ status: 'active' }];
              }
              if (table === schema.staffProfiles) {
                return [{ role, branchIds: [], isActive: true }];
              }
              return [];
            }),
          })),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;

    const mockService = {
      submitPublicDataRequest: vi.fn().mockResolvedValue(mockDto),
      listRequests: vi.fn().mockResolvedValue({
        items: [mockDto],
        total: 1,
        page: 1,
        limit: 20,
      }),
      handleRequest: vi.fn().mockResolvedValue({ request: { ...mockDto, status: 'completed' } }),
    } as unknown as ComplianceService;

    const app = express();
    app.use(express.json());

    app.post(
      '/api/v1/public/cards/:publicId/data-request',
      validateBody(publicDataRequestBodySchema),
      createPublicDataRequestHandler(mockService),
    );
    app.get(
      '/api/v1/privacy/requests',
      requireAuth({ auth: mockAuth }),
      resolveTenantContext({ auth: mockAuth, db: mockDb }),
      requireRole('owner'),
      createListPrivacyRequestsHandler(mockService),
    );
    app.post(
      '/api/v1/privacy/requests',
      requireAuth({ auth: mockAuth }),
      resolveTenantContext({ auth: mockAuth, db: mockDb }),
      requireRole('owner'),
      validateBody(handlePrivacyRequestBodySchema),
      createHandlePrivacyRequestHandler(mockService),
    );

    app.use(errorHandler);
    return { app, mockService };
  }

  it('accepts valid public data-request and rejects unknown fields or bad publicId', async () => {
    const { app, mockService } = buildTestApp();

    const okRes = await request(app)
      .post(`/api/v1/public/cards/${cardPublicId}/data-request`)
      .send({ type: 'export', reason: 'Copy please' })
      .expect(201);
    expect(okRes.body.data.id).toBe('prv_1');
    expect(mockService.submitPublicDataRequest).toHaveBeenCalledTimes(1);

    await request(app)
      .post('/api/v1/public/cards/not-a-card-id/data-request')
      .send({ type: 'export' })
      .expect(400);

    await request(app)
      .post(`/api/v1/public/cards/${cardPublicId}/data-request`)
      .send({ type: 'export', extraField: 'nope' })
      .expect(400);
  });

  it('requires authentication and owner role on /api/v1/privacy/requests and validates inputs', async () => {
    const unauth = buildTestApp({ authenticated: false });
    await request(unauth.app).get('/api/v1/privacy/requests').expect(401);
    await request(unauth.app)
      .post('/api/v1/privacy/requests')
      .send({ requestId: 'prv_1', action: 'approve' })
      .expect(401);

    const manager = buildTestApp({ role: 'manager' });
    await request(manager.app).get('/api/v1/privacy/requests').expect(403);
    await request(manager.app)
      .post('/api/v1/privacy/requests')
      .send({ requestId: 'prv_1', action: 'approve' })
      .expect(403);

    const employee = buildTestApp({ role: 'employee' });
    await request(employee.app).get('/api/v1/privacy/requests').expect(403);
    await request(employee.app)
      .post('/api/v1/privacy/requests')
      .send({ customerId: 'cst_1', type: 'delete' })
      .expect(403);

    const owner = buildTestApp({ role: 'owner' });
    await request(owner.app).get('/api/v1/privacy/requests?status=invalid').expect(400);
    await request(owner.app)
      .post('/api/v1/privacy/requests')
      .send({ requestId: '   ', action: 'approve' })
      .expect(400);

    const listRes = await request(owner.app)
      .get('/api/v1/privacy/requests?status=pending')
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.meta.total).toBe(1);

    const handleRes = await request(owner.app)
      .post('/api/v1/privacy/requests')
      .send({ requestId: 'prv_1', action: 'approve' })
      .expect(200);
    expect(handleRes.body.data.request.status).toBe('completed');

    const directRes = await request(owner.app)
      .post('/api/v1/privacy/requests')
      .send({ customerId: 'cst_1', type: 'delete', reason: 'Walk-in request' })
      .expect(201);
    expect(directRes.body.data.request.status).toBe('completed');
  });

  it('registers compliance routes in the OpenAPI document', () => {
    const doc = buildOpenApiDocument();
    expect(doc.paths['/api/v1/public/cards/{publicId}/data-request']?.post).toBeDefined();
    expect(doc.paths['/api/v1/privacy/requests']?.get).toBeDefined();
    expect(doc.paths['/api/v1/privacy/requests']?.post).toBeDefined();
  });
});
