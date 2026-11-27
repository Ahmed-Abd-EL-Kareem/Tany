import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createVoidStampHandler } from '@/modules/stamps/controller.js';
import { StampsService } from '@/modules/stamps/service.js';
import { BadRequestError, NotFoundError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { VoidResultData } from '@/modules/stamps/schemas.js';

describe('Void Stamp HTTP Route (POST /api/v1/stamps/:txId/void)', () => {
  const mockUser: schema.User = {
    id: 'usr_mgr_1',
    name: 'Ahmed Manager',
    email: 'manager@cafe.eg',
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
    token: 'tok_sess_1',
    userId: 'usr_mgr_1',
    activeOrganizationId: 'biz_cafe_1',
    impersonatedBy: null,
    ipAddress: '127.0.0.1',
    userAgent: 'test-client',
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function createMockAuth(sessionData: { user: schema.User; session: schema.Session } | null) {
    return {
      api: {
        getSession: vi.fn().mockResolvedValue(sessionData),
      },
    } as unknown as Auth;
  }

  function createMockDb(
    options: { role?: string; isStaffActive?: boolean; staffBranchIds?: string[] } = {},
  ) {
    const role = options.role ?? 'manager';
    const isStaffActive = options.isStaffActive ?? true;
    const staffBranchIds = options.staffBranchIds ?? ['brn_main_1'];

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
            if (table === schema.branches) {
              return [{ id: 'brn_main_1' }];
            }
            if (table === schema.staffProfiles) {
              return {
                limit: vi.fn().mockResolvedValue([
                  {
                    isActive: isStaffActive,
                    branchIds: staffBranchIds,
                  },
                ]),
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

  const mockVoidResult: VoidResultData = {
    transaction: {
      id: 'tx_void_1',
      businessId: 'biz_cafe_1',
      branchId: 'brn_main_1',
      cardId: 'crd_card_1',
      staffId: 'usr_mgr_1',
      type: 'void',
      qty: -2,
      idempotencyKey: 'idem_void_12345678',
      createdAt: new Date('2026-11-19T12:00:00Z'),
    },
    voidedTransactionId: 'tx_stamp_1',
    card: {
      id: 'crd_card_1',
      stamps: 3,
      rewardsAvailable: 1,
      lastVisitAt: new Date('2026-11-19T10:00:00Z'),
    },
    reason: 'Accidental double stamp at POS checkout',
    replayed: false,
  };

  let mockService: StampsService;

  beforeEach(() => {
    mockService = {
      voidStampTransaction: vi.fn().mockResolvedValue(mockVoidResult),
    } as unknown as StampsService;
  });

  function buildApp(
    options: {
      authenticated?: boolean;
      role?: string;
      isStaffActive?: boolean;
    } = {},
  ) {
    const app = express();
    app.use(express.json());

    const sessionData =
      options.authenticated !== false ? { user: mockUser, session: mockSession } : null;
    const auth = createMockAuth(sessionData);
    const db = createMockDb({
      role: options.role ?? 'manager',
      isStaffActive: options.isStaffActive ?? true,
    });

    app.post(
      '/api/v1/stamps/:txId/void',
      requireAuth({ auth }),
      resolveTenantContext({ auth, db }),
      requireRole('owner', 'manager'),
      createVoidStampHandler(mockService),
    );

    app.use(errorHandler);
    return app;
  }

  it('returns 401 when unauthenticated', async () => {
    const app = buildApp({ authenticated: false });
    const res = await request(app)
      .post('/api/v1/stamps/tx_stamp_1/void')
      .send({ reason: 'Accidental double stamp', idempotencyKey: 'idem_12345678' });

    expect(res.status).toBe(401);
  });

  it('returns 403 when role is employee (only owner or manager permitted)', async () => {
    const app = buildApp({ role: 'employee' });
    const res = await request(app)
      .post('/api/v1/stamps/tx_stamp_1/void')
      .send({ reason: 'Accidental double stamp', idempotencyKey: 'idem_12345678' });

    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain('Access denied');
  });

  it('returns 400 when reason is missing or shorter than 3 characters', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/v1/stamps/tx_stamp_1/void')
      .send({ reason: 'no', idempotencyKey: 'idem_12345678' });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Validation failed');
  });

  it('returns 400 when idempotency key is missing', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/v1/stamps/tx_stamp_1/void')
      .send({ reason: 'Accidental double stamp' });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Idempotency key is required');
  });

  it('successfully voids stamp when caller is manager', async () => {
    const app = buildApp({ role: 'manager' });
    const res = await request(app).post('/api/v1/stamps/tx_stamp_1/void').send({
      reason: 'Accidental double stamp at POS checkout',
      idempotencyKey: 'idem_void_12345678',
    });

    expect(res.status).toBe(200);
    expect(res.body.data.transaction.id).toBe('tx_void_1');
    expect(res.body.data.voidedTransactionId).toBe('tx_stamp_1');
    expect(res.body.data.card.stamps).toBe(3);
    expect(mockService.voidStampTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ businessId: 'biz_cafe_1', role: 'manager' }),
      'tx_stamp_1',
      {
        reason: 'Accidental double stamp at POS checkout',
        idempotencyKey: 'idem_void_12345678',
      },
    );
  });

  it('successfully voids stamp when caller is owner', async () => {
    const app = buildApp({ role: 'owner' });
    const res = await request(app).post('/api/v1/stamps/tx_stamp_1/void').send({
      reason: 'Accidental double stamp at POS checkout',
      idempotencyKey: 'idem_void_12345678',
    });

    expect(res.status).toBe(200);
    expect(mockService.voidStampTransaction).toHaveBeenCalled();
  });

  it('accepts idempotency key via Idempotency-Key header', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/v1/stamps/tx_stamp_1/void')
      .set('Idempotency-Key', 'idem_hdr_12345678')
      .send({
        reason: 'Accidental double stamp at POS checkout',
      });

    expect(res.status).toBe(200);
    expect(mockService.voidStampTransaction).toHaveBeenCalledWith(expect.anything(), 'tx_stamp_1', {
      reason: 'Accidental double stamp at POS checkout',
      idempotencyKey: 'idem_hdr_12345678',
    });
  });

  it('propagates NotFoundError when transaction does not exist', async () => {
    vi.mocked(mockService.voidStampTransaction).mockRejectedValueOnce(
      new NotFoundError('Transaction not found'),
    );

    const app = buildApp();
    const res = await request(app).post('/api/v1/stamps/tx_missing/void').send({
      reason: 'Accidental double stamp at POS checkout',
      idempotencyKey: 'idem_void_12345678',
    });

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Transaction not found');
  });

  it('propagates BadRequestError when reward was already redeemed', async () => {
    vi.mocked(mockService.voidStampTransaction).mockRejectedValueOnce(
      new BadRequestError(
        'Cannot void stamp transaction: the reward earned from this stamp has already been redeemed',
      ),
    );

    const app = buildApp();
    const res = await request(app).post('/api/v1/stamps/tx_stamp_1/void').send({
      reason: 'Accidental double stamp at POS checkout',
      idempotencyKey: 'idem_void_12345678',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('already been redeemed');
  });
});
