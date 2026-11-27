import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { createRedemptionsHandler } from '@/modules/stamps/controller.js';
import { StampsService } from '@/modules/stamps/service.js';
import { BadRequestError, NotFoundError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { Auth } from '@/modules/auth/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { RedemptionResultData } from '@/modules/stamps/schemas.js';

describe('Redemptions HTTP Route (POST /api/v1/redemptions)', () => {
  const mockUser: schema.User = {
    id: 'usr_emp_1',
    name: 'Mohamed Staff',
    email: 'staff@cafe.eg',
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
    userId: 'usr_emp_1',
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
    const role = options.role ?? 'employee';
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
            if (table === schema.branches) {
              return [{ id: 'brn_main_1' }];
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
    stampsServiceInstance: StampsService,
  ) {
    const app = express();
    app.use(express.json());

    const router = express.Router();
    router.post(
      '/redemptions',
      requireAuth({ auth: authMock }),
      resolveTenantContext({ auth: authMock, db: dbMock }),
      requireRole('owner', 'manager', 'employee'),
      createRedemptionsHandler(stampsServiceInstance),
    );

    app.use('/api/v1', router);
    app.use(errorHandler);

    return app;
  }

  const mockRedeemResult: RedemptionResultData = {
    transaction: {
      id: 'tx_redeem_123',
      businessId: 'biz_cafe_1',
      branchId: 'brn_main_1',
      cardId: 'crd_01hy4abc123',
      staffId: 'usr_emp_1',
      type: 'redeem',
      qty: 1,
      idempotencyKey: 'idem_redeem_valid_key_123',
      createdAt: new Date('2026-11-19T15:00:00Z'),
    },
    card: {
      id: 'crd_01hy4abc123',
      stamps: 4,
      rewardsAvailable: 0,
      lastVisitAt: new Date('2026-11-19T15:00:00Z'),
    },
    replayed: false,
  };

  let mockService: {
    redeemReward: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockService = {
      redeemReward: vi.fn(),
    };
  });

  it('returns 200 on valid redemption request with idempotencyKey in body', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    mockService.redeemReward.mockResolvedValue(mockRedeemResult);

    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        qty: 1,
        idempotencyKey: 'idem_redeem_valid_key_123',
      })
      .expect(200);

    expect(res.body.data.transaction.id).toBe('tx_redeem_123');
    expect(res.body.data.transaction.type).toBe('redeem');
    expect(res.body.data.card.rewardsAvailable).toBe(0);
    expect(res.body.data.replayed).toBe(false);
  });

  it('returns 200 on valid redemption request with Idempotency-Key header', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    mockService.redeemReward.mockResolvedValue(mockRedeemResult);

    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .set('Idempotency-Key', 'idem_redeem_header_key_123')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        qty: 1,
      })
      .expect(200);

    expect(res.body.data.transaction.id).toBe('tx_redeem_123');
    expect(mockService.redeemReward).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        idempotencyKey: 'idem_redeem_header_key_123',
      }),
    );
  });

  it('returns 400 if idempotency key is missing from both body and header', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        qty: 1,
      })
      .expect(400);

    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.message).toContain('Idempotency key is required');
  });

  it('returns 400 if cardId or branchId is missing', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        qty: 1,
        idempotencyKey: 'idem_valid_key_123',
      })
      .expect(400);

    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.message).toContain('Validation failed');
  });

  it('returns 400 if qty is less than 1 or exceeds 10', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        qty: 11,
        idempotencyKey: 'idem_valid_key_123',
      })
      .expect(400);

    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('returns 400 if service throws insufficient balance', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    mockService.redeemReward.mockRejectedValue(
      new BadRequestError('Insufficient reward balance to redeem'),
    );

    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        qty: 1,
        idempotencyKey: 'idem_valid_key_123',
      })
      .expect(400);

    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.message).toContain('Insufficient reward balance');
  });

  it('returns 401 if unauthenticated', async () => {
    const auth = createMockAuth(null);
    const db = createMockDb({ role: 'employee' });
    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        idempotencyKey: 'idem_valid_key_123',
      })
      .expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 403 if staff account is deactivated', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee', isStaffActive: false });
    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        idempotencyKey: 'idem_valid_key_123',
      })
      .expect(403);

    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res.body.error.message).toContain('deactivated');
  });

  it('returns 404 when card is not found', async () => {
    const auth = createMockAuth({ user: mockUser, session: mockSession });
    const db = createMockDb({ role: 'employee' });
    mockService.redeemReward.mockRejectedValue(new NotFoundError('Card not found'));

    const app = createTestApp(auth, db, mockService as unknown as StampsService);

    const res = await request(app)
      .post('/api/v1/redemptions')
      .send({
        cardId: 'crd_01hy4abc123',
        branchId: 'brn_main_1',
        idempotencyKey: 'idem_valid_key_123',
      })
      .expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toBe('Card not found');
  });
});
