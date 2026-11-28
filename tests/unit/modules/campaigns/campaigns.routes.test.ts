import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createListCampaignsHandler,
  createGetCampaignHandler,
  createCreateCampaignHandler,
  createUpdateCampaignHandler,
  createDeleteCampaignHandler,
  createScheduleCampaignHandler,
  createCancelCampaignHandler,
  createPreviewCampaignHandler,
  createSendCampaignHandler,
  createListCampaignSendsHandler,
} from '@/modules/campaigns/controller.js';
import {
  createCampaignSchema,
  updateCampaignSchema,
  scheduleCampaignSchema,
} from '@/modules/campaigns/schemas.js';
import { CampaignsService } from '@/modules/campaigns/service.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';
import { NotFoundError, BadRequestError, PlanLimitExceededError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { Campaign } from '@/db/schema/campaigns.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Campaigns Controller & Routes (Step 8.4)', () => {
  const mockUser: schema.User = {
    id: 'usr_1',
    name: 'Tarek Owner',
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

  const mockCampaign: Campaign = {
    id: 'cmp_1',
    businessId: 'biz_cafe_1',
    name: 'حملة الصيف',
    message: 'خصم خاص لأعضاء الولاء',
    channel: 'whatsapp',
    templateName: null,
    templateLanguage: null,
    templateComponents: null,
    segmentType: 'all',
    segmentConfig: {},
    status: 'draft',
    scheduledAt: null,
    sentAt: null,
    totalRecipients: 0,
    successfulSends: 0,
    failedSends: 0,
    createdBy: 'usr_1',
    createdAt: new Date('2026-11-25T10:00:00.000Z'),
    updatedAt: new Date('2026-11-25T10:00:00.000Z'),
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
            return {
              limit: vi.fn().mockResolvedValue([]),
            };
          }),
        })),
      })),
    } as unknown as PostgresJsDatabase<typeof schema>;
  }

  function setupTestApp(options: {
    role?: string | null;
    authenticated?: boolean;
    mockService?: Partial<CampaignsService>;
  }) {
    const app = express();
    app.use(express.json());

    const auth = createMockAuth(
      options.authenticated === false ? null : { user: mockUser, session: mockSession },
    );
    const db = createMockDb(options.role === undefined ? 'owner' : options.role);
    const service = (options.mockService ?? {}) as CampaignsService;

    const authGuards = [
      requireAuth({ auth }),
      resolveTenantContext({ auth, db }),
      requireRole('owner', 'manager'),
    ];

    app.get('/api/v1/campaigns', ...authGuards, createListCampaignsHandler(service));
    app.post(
      '/api/v1/campaigns',
      ...authGuards,
      validateBody(createCampaignSchema),
      createCreateCampaignHandler(service),
    );
    app.get('/api/v1/campaigns/:id', ...authGuards, createGetCampaignHandler(service));
    app.patch(
      '/api/v1/campaigns/:id',
      ...authGuards,
      validateBody(updateCampaignSchema),
      createUpdateCampaignHandler(service),
    );
    app.delete('/api/v1/campaigns/:id', ...authGuards, createDeleteCampaignHandler(service));
    app.post(
      '/api/v1/campaigns/:id/schedule',
      ...authGuards,
      validateBody(scheduleCampaignSchema),
      createScheduleCampaignHandler(service),
    );
    app.post('/api/v1/campaigns/:id/cancel', ...authGuards, createCancelCampaignHandler(service));
    app.get('/api/v1/campaigns/:id/preview', ...authGuards, createPreviewCampaignHandler(service));
    app.post('/api/v1/campaigns/:id/send', ...authGuards, createSendCampaignHandler(service));
    app.get('/api/v1/campaigns/:id/sends', ...authGuards, createListCampaignSendsHandler(service));

    app.use(errorHandler);
    return app;
  }

  describe('Auth & Role Guards', () => {
    it('returns 401 when unauthenticated', async () => {
      const app = setupTestApp({ authenticated: false });
      const res = await request(app).get('/api/v1/campaigns');
      expect(res.status).toBe(401);
    });

    it('returns 403 when an employee tries to access campaigns', async () => {
      const app = setupTestApp({ role: 'employee' });
      const res = await request(app).post('/api/v1/campaigns').send({
        name: 'حملة الموظف',
        message: 'اختبار',
      });
      expect(res.status).toBe(403);
    });

    it('allows manager role to manage campaigns', async () => {
      const mockService: Partial<CampaignsService> = {
        listCampaigns: vi.fn(async () => ({
          data: [mockCampaign],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })),
      };
      const app = setupTestApp({ role: 'manager', mockService });
      const res = await request(app).get('/api/v1/campaigns');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });
  });

  describe('CRUD & Validation', () => {
    it('POST /api/v1/campaigns creates a draft campaign (201)', async () => {
      const mockService: Partial<CampaignsService> = {
        createCampaign: vi.fn(async () => mockCampaign),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const res = await request(app).post('/api/v1/campaigns').send({
        name: 'حملة الصيف',
        message: 'خصم خاص لأعضاء الولاء',
        channel: 'whatsapp',
        segmentType: 'all',
      });

      expect(res.status).toBe(201);
      expect(res.body.data.id).toBe('cmp_1');
      expect(mockService.createCampaign).toHaveBeenCalledTimes(1);
    });

    it('POST /api/v1/campaigns rejects inactive_days without inactiveDays (400)', async () => {
      const app = setupTestApp({ role: 'owner' });

      const res = await request(app).post('/api/v1/campaigns').send({
        name: 'حملة العملاء',
        message: 'اشتقنالك',
        segmentType: 'inactive_days',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('GET /api/v1/campaigns/:id returns 404 when missing', async () => {
      const mockService: Partial<CampaignsService> = {
        getCampaign: vi.fn(async () => {
          throw new NotFoundError('Campaign not found');
        }),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const res = await request(app).get('/api/v1/campaigns/cmp_missing');
      expect(res.status).toBe(404);
    });

    it('PATCH /api/v1/campaigns/:id updates a draft campaign (200)', async () => {
      const mockService: Partial<CampaignsService> = {
        updateCampaign: vi.fn(async () => ({ ...mockCampaign, name: 'حملة محدثة' })),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const res = await request(app).patch('/api/v1/campaigns/cmp_1').send({
        name: 'حملة محدثة',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('حملة محدثة');
    });

    it('DELETE /api/v1/campaigns/:id returns 204 No Content', async () => {
      const mockService: Partial<CampaignsService> = {
        deleteCampaign: vi.fn(async () => undefined),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const res = await request(app).delete('/api/v1/campaigns/cmp_1');
      expect(res.status).toBe(204);
    });
  });

  describe('Scheduling, Cancellation & Audience Preview', () => {
    it('POST /api/v1/campaigns/:id/schedule schedules campaign (200) and rejects invalid dates (400)', async () => {
      const scheduledAt = '2026-12-01T14:00:00.000Z';
      const mockService: Partial<CampaignsService> = {
        scheduleCampaign: vi.fn(async (_id, dateIso) => {
          if (dateIso.startsWith('2020-')) {
            throw new BadRequestError('scheduledAt must be a future date and time');
          }
          return {
            ...mockCampaign,
            status: 'scheduled' as const,
            scheduledAt: new Date(dateIso),
          };
        }),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const badFormat = await request(app)
        .post('/api/v1/campaigns/cmp_1/schedule')
        .send({ scheduledAt: 'not-a-date' });
      expect(badFormat.status).toBe(400);

      const pastRes = await request(app)
        .post('/api/v1/campaigns/cmp_1/schedule')
        .send({ scheduledAt: '2020-01-01T00:00:00.000Z' });
      expect(pastRes.status).toBe(400);

      const okRes = await request(app)
        .post('/api/v1/campaigns/cmp_1/schedule')
        .send({ scheduledAt });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.status).toBe('scheduled');
    });

    it('POST /api/v1/campaigns/:id/cancel transitions to cancelled (200)', async () => {
      const mockService: Partial<CampaignsService> = {
        cancelCampaign: vi.fn(async () => ({ ...mockCampaign, status: 'cancelled' as const })),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const res = await request(app).post('/api/v1/campaigns/cmp_1/cancel');
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('cancelled');
    });

    it('GET /api/v1/campaigns/:id/preview returns audience count and sample', async () => {
      const mockService: Partial<CampaignsService> = {
        previewAudience: vi.fn(async (_id, sampleLimit) => ({
          campaignId: 'cmp_1',
          segmentType: 'near_reward' as const,
          totalCount: 15,
          sample: [
            {
              customerId: 'cst_1',
              name: 'أحمد',
              phone: '+201012345678',
              lastVisitAt: null,
              stampsRemaining: 1,
            },
          ].slice(0, sampleLimit),
        })),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const res = await request(app).get('/api/v1/campaigns/cmp_1/preview?sampleLimit=5');
      expect(res.status).toBe(200);
      expect(res.body.data.totalCount).toBe(15);
      expect(res.body.data.sample).toHaveLength(1);
      expect(mockService.previewAudience).toHaveBeenCalledWith('cmp_1', 5);
    });
  });

  describe('Send & Delivery Log (Step 8.5)', () => {
    it('POST /api/v1/campaigns/:id/send queues campaign (202) and returns 403 when quota exceeded', async () => {
      const mockService: Partial<CampaignsService> = {
        sendCampaign: vi
          .fn()
          .mockResolvedValueOnce({ ...mockCampaign, status: 'sending', totalRecipients: 12 })
          .mockRejectedValueOnce(new PlanLimitExceededError('Monthly message quota exceeded')),
      };
      const app = setupTestApp({ role: 'owner', mockService });

      const okRes = await request(app).post('/api/v1/campaigns/cmp_1/send');
      expect(okRes.status).toBe(202);
      expect(okRes.body.data.status).toBe('sending');
      expect(okRes.body.data.totalRecipients).toBe(12);

      const quotaRes = await request(app).post('/api/v1/campaigns/cmp_1/send');
      expect(quotaRes.status).toBe(403);
      expect(quotaRes.body.error.code).toBe('PLAN_LIMIT_EXCEEDED');
    });

    it('GET /api/v1/campaigns/:id/sends returns paginated delivery logs', async () => {
      const mockService: Partial<CampaignsService> = {
        listCampaignSends: vi.fn(async () => ({
          data: [
            {
              id: 'snd_1',
              businessId: 'biz_cafe_1',
              campaignId: 'cmp_1',
              customerId: 'cst_1',
              phone: '+201012345678',
              channel: 'whatsapp' as const,
              status: 'sent' as const,
              externalId: 'ext_1',
              errorMessage: null,
              sentAt: new Date('2026-11-25T15:30:00.000Z'),
              claimedAt: null,
              claimToken: null,
              leaseExpiresAt: null,
              attemptCount: 1,
              maxAttempts: 3,
              nextAttemptAt: null,
              createdAt: new Date('2026-11-25T15:30:00.000Z'),
            },
          ],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })),
      };
      const app = setupTestApp({ role: 'manager', mockService });

      const res = await request(app).get('/api/v1/campaigns/cmp_1/sends?status=sent&page=1');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].status).toBe('sent');
      expect(mockService.listCampaignSends).toHaveBeenCalledWith('cmp_1', {
        status: 'sent',
        page: 1,
        limit: 20,
      });
    });
  });

  describe('OpenAPI Registration', () => {
    it('registers all Step 8.4 & 8.5 campaign routes in the OpenAPI spec', async () => {
      await import('@/modules/campaigns/index.js');
      const doc = buildOpenApiDocument();

      expect(doc.paths['/api/v1/campaigns']?.get).toBeDefined();
      expect(doc.paths['/api/v1/campaigns']?.post).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}']?.get).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}']?.patch).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}']?.delete).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}/schedule']?.post).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}/cancel']?.post).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}/preview']?.get).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}/send']?.post).toBeDefined();
      expect(doc.paths['/api/v1/campaigns/{id}/sends']?.get).toBeDefined();
    });
  });
});
