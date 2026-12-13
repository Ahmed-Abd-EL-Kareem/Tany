import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  ImpersonationService,
  createAdminImpersonateUserHandler,
  createAdminStopImpersonatingHandler,
  impersonateUserBodySchema,
} from '@/modules/admin/index.js';
import { BadRequestError, NotFoundError, ForbiddenError } from '@/platform/errors.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { validateBody } from '@/middleware/validate.js';
import type { User, Session } from '@/db/schema/auth.js';
import type { AuditService } from '@/modules/audit/service.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/db/schema/index.js';
import { requireAuth, requireSuperadmin, type AuthMiddlewareOptions } from '@/middleware/auth.js';

describe('Superadmin Impersonation (Step 7.6)', () => {
  const mockDate = new Date('2026-11-21T12:00:00.000Z');

  const superadminUser: User = {
    id: 'usr_superadmin',
    name: 'Super Admin',
    email: 'admin@tany.eg',
    emailVerified: true,
    image: null,
    role: 'superadmin',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const targetMerchantUser: User = {
    id: 'usr_merchant_1',
    name: 'Omar Merchant',
    email: 'omar@cairocafe.eg',
    emailVerified: true,
    image: null,
    role: 'user',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const targetSuperadminUser: User = {
    id: 'usr_superadmin_peer',
    name: 'Peer Admin',
    email: 'peer@tany.eg',
    emailVerified: true,
    image: null,
    role: 'superadmin',
    banned: false,
    banReason: null,
    banExpires: null,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const targetBannedUser: User = {
    id: 'usr_banned_1',
    name: 'Banned Merchant',
    email: 'banned@bad.eg',
    emailVerified: true,
    image: null,
    role: 'user',
    banned: true,
    banReason: 'Fraudulent activity',
    banExpires: null,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  // ---------------------------------------------------------------------------
  // 1. ImpersonationService Unit Tests
  // ---------------------------------------------------------------------------
  describe('ImpersonationService', () => {
    let mockDb: {
      select: ReturnType<typeof vi.fn>;
      insert: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    let mockAuditService: {
      record: ReturnType<typeof vi.fn>;
    };
    let service: ImpersonationService;

    beforeEach(() => {
      mockDb = {
        select: vi.fn(),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockResolvedValue(undefined),
        }),
        delete: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      };
      mockAuditService = {
        record: vi.fn().mockResolvedValue({ id: 'aud_1' }),
      };

      service = new ImpersonationService({
        db: mockDb as unknown as PostgresJsDatabase<typeof schema>,
        auditService: mockAuditService as unknown as AuditService,
        tokenGenerator: () => 'test_mock_token_1234567890abcdef',
        idGenerator: () => 'sess_impersonate_01',
      });
    });

    it('rejects self-impersonation with BadRequestError', async () => {
      await expect(
        service.impersonateUser('usr_superadmin', 'usr_superadmin', {
          reason: 'Testing self',
        }),
      ).rejects.toThrow(BadRequestError);

      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it('rejects when target user does not exist with NotFoundError', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      await expect(
        service.impersonateUser('usr_superadmin', 'usr_unknown', {
          reason: 'Support inquiry #101',
        }),
      ).rejects.toThrow(NotFoundError);

      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it('rejects impersonating another superadmin with ForbiddenError', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([targetSuperadminUser]),
          }),
        }),
      });

      await expect(
        service.impersonateUser('usr_superadmin', 'usr_superadmin_peer', {
          reason: 'Attempting admin access',
        }),
      ).rejects.toThrow(ForbiddenError);

      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it('rejects impersonating a banned user with ForbiddenError', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([targetBannedUser]),
          }),
        }),
      });

      await expect(
        service.impersonateUser('usr_superadmin', 'usr_banned_1', {
          reason: 'Investigating ban',
        }),
      ).rejects.toThrow(ForbiddenError);

      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it('rejects when target user is not a member of the requested businessId', async () => {
      let callCount = 0;
      mockDb.select.mockImplementation(() => ({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockImplementation(() => {
            callCount++;
            return {
              limit: vi.fn().mockResolvedValue(
                callCount === 1 ? [targetMerchantUser] : [], // membership query returns empty
              ),
            };
          }),
        }),
      }));

      await expect(
        service.impersonateUser('usr_superadmin', 'usr_merchant_1', {
          reason: 'Verifying permissions',
          businessId: 'biz_unaffiliated',
        }),
      ).rejects.toThrow(BadRequestError);

      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it('successfully creates an impersonated session and writes audit log', async () => {
      let callCount = 0;
      mockDb.select.mockImplementation(() => ({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockImplementation(() => {
            callCount++;
            return {
              limit: vi
                .fn()
                .mockResolvedValue(
                  callCount === 1 ? [targetMerchantUser] : [{ organizationId: 'biz_cairo_cafe' }],
                ),
            };
          }),
        }),
      }));

      const beforeTime = Date.now();
      const result = await service.impersonateUser(
        'usr_superadmin',
        'usr_merchant_1',
        {
          reason: 'Customer reported stamp card bug in Cairo branch',
          durationMinutes: 30,
        },
        { ipAddress: '192.168.1.1', userAgent: 'Mozilla/5.0' },
      );

      // Verify returned session
      expect(result.sessionToken).toBe('test_mock_token_1234567890abcdef');
      expect(result.user.id).toBe('usr_merchant_1');
      expect(result.user.email).toBe('omar@cairocafe.eg');
      expect(result.businessId).toBe('biz_cairo_cafe');

      const expiryMs = new Date(result.expiresAt).getTime();
      expect(expiryMs).toBeGreaterThanOrEqual(beforeTime + 30 * 60 * 1000 - 1000);
      expect(expiryMs).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000 + 1000);

      // Verify db insert
      expect(mockDb.insert).toHaveBeenCalled();

      // Verify mandatory audit log entry
      expect(mockAuditService.record).toHaveBeenCalledWith({
        action: 'admin.impersonate',
        actorId: 'usr_superadmin',
        target: 'usr_merchant_1',
        businessId: 'biz_cairo_cafe',
        metadata: {
          reason: 'Customer reported stamp card bug in Cairo branch',
          durationMinutes: 30,
          sessionId: 'sess_impersonate_01',
          ipAddress: '192.168.1.1',
          userAgent: 'Mozilla/5.0',
        },
      });
    });

    it('allows stopImpersonating and logs termination audit', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([
              {
                id: 'sess_impersonate_01',
                token: 'tok_active_impersonation',
                userId: 'usr_merchant_1',
                activeOrganizationId: 'biz_cairo_cafe',
                impersonatedBy: 'usr_superadmin',
              },
            ]),
          }),
        }),
      });

      const result = await service.stopImpersonating('tok_active_impersonation', 'usr_merchant_1');

      expect(result.success).toBe(true);
      expect(mockDb.delete).toHaveBeenCalled();
      expect(mockAuditService.record).toHaveBeenCalledWith({
        action: 'admin.impersonate.stopped',
        actorId: 'usr_superadmin',
        target: 'usr_merchant_1',
        businessId: 'biz_cairo_cafe',
        metadata: {
          sessionId: 'sess_impersonate_01',
          stoppedBy: 'usr_merchant_1',
        },
      });
    });

    it('rejects stopImpersonating when session is not an impersonation session', async () => {
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([
              {
                id: 'sess_regular_01',
                token: 'tok_regular',
                userId: 'usr_merchant_1',
                impersonatedBy: null, // NOT impersonated
              },
            ]),
          }),
        }),
      });

      await expect(service.stopImpersonating('tok_regular', 'usr_merchant_1')).rejects.toThrow(
        BadRequestError,
      );

      expect(mockDb.delete).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // 2. HTTP Routes & Authorization Integration Tests
  // ---------------------------------------------------------------------------
  describe('HTTP Endpoints & Authorization', () => {
    const regularMerchant: User = {
      id: 'usr_merchant_owner',
      name: 'Merchant Owner',
      email: 'owner@shop.eg',
      emailVerified: true,
      image: null,
      role: 'user',
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: mockDate,
      updatedAt: mockDate,
    };

    const regularSession: Session = {
      id: 'sess_regular',
      token: 'tok_regular_session',
      userId: 'usr_merchant_owner',
      activeOrganizationId: 'biz_shop',
      impersonatedBy: null,
      ipAddress: '127.0.0.1',
      userAgent: 'test-client',
      createdAt: mockDate,
      updatedAt: mockDate,
      expiresAt: new Date(Date.now() + 3600000),
    };

    const impersonatedSession: Session = {
      id: 'sess_impersonated',
      token: 'tok_impersonated_session',
      userId: 'usr_merchant_1',
      activeOrganizationId: 'biz_shop',
      impersonatedBy: 'usr_superadmin',
      ipAddress: '127.0.0.1',
      userAgent: 'test-client',
      createdAt: mockDate,
      updatedAt: mockDate,
      expiresAt: new Date(Date.now() + 3600000),
    };

    const createMockAuth = (currentUser: User | null, currentSession: Session = regularSession) => {
      return {
        api: {
          getSession: vi.fn().mockImplementation(async () => {
            if (!currentUser) return null;
            return {
              user: currentUser,
              session: { ...currentSession, userId: currentUser.id },
            };
          }),
        },
      };
    };

    const buildTestApp = (
      currentUser: User | null,
      service: ImpersonationService,
      currentSession: Session = regularSession,
      nodeEnv: 'development' | 'test' | 'production' = 'test',
    ) => {
      const app = express();
      app.use(express.json());

      const authOpts: AuthMiddlewareOptions = {
        auth: createMockAuth(
          currentUser,
          currentSession,
        ) as unknown as AuthMiddlewareOptions['auth'],
      };

      const envConfig = {
        NODE_ENV: nodeEnv,
        BETTER_AUTH_SECRET: 'test_better_auth_secret_32_characters_ok',
      };

      app.post(
        '/api/v1/admin/impersonate/stop',
        requireAuth(authOpts),
        createAdminStopImpersonatingHandler(service, envConfig),
      );

      app.post(
        '/api/v1/admin/impersonate/:userId',
        requireAuth(authOpts),
        requireSuperadmin,
        validateBody(impersonateUserBodySchema),
        createAdminImpersonateUserHandler(service, envConfig),
      );

      app.use(errorHandler);
      return app;
    };

    let mockService: {
      impersonateUser: ReturnType<typeof vi.fn>;
      stopImpersonating: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
      mockService = {
        impersonateUser: vi.fn().mockResolvedValue({
          sessionToken: 'tok_generated_123',
          expiresAt: '2026-11-21T13:00:00.000Z',
          user: {
            id: 'usr_merchant_1',
            name: 'Omar Merchant',
            email: 'omar@cairocafe.eg',
            role: 'user',
          },
          businessId: 'biz_shop',
        }),
        stopImpersonating: vi.fn().mockResolvedValue({
          success: true,
          message: 'Impersonation session terminated',
        }),
      };
    });

    it('rejects unauthenticated requests to impersonate with 401', async () => {
      const app = buildTestApp(null, mockService as unknown as ImpersonationService);

      const res = await request(app)
        .post('/api/v1/admin/impersonate/usr_merchant_1')
        .send({ reason: 'Investigating customer ticket' });

      expect(res.status).toBe(401);
      expect(mockService.impersonateUser).not.toHaveBeenCalled();
    });

    it('rejects regular merchant owner with 403 FORBIDDEN', async () => {
      const app = buildTestApp(regularMerchant, mockService as unknown as ImpersonationService);

      const res = await request(app)
        .post('/api/v1/admin/impersonate/usr_merchant_1')
        .send({ reason: 'Investigating customer ticket' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(mockService.impersonateUser).not.toHaveBeenCalled();
    });

    it('rejects request with invalid or missing reason (< 5 chars) with 400', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as ImpersonationService);

      const res = await request(app)
        .post('/api/v1/admin/impersonate/usr_merchant_1')
        .send({ reason: 'Fix' }); // only 3 chars

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(mockService.impersonateUser).not.toHaveBeenCalled();
    });

    it('allows superadmin to establish impersonation session and sets cookie', async () => {
      const app = buildTestApp(superadminUser, mockService as unknown as ImpersonationService);

      const res = await request(app)
        .post('/api/v1/admin/impersonate/usr_merchant_1')
        .send({
          reason: 'Investigating stamp balance discrepancy',
          durationMinutes: 45,
        })
        .expect(200);

      expect(res.body.data.sessionToken).toBe('tok_generated_123');
      expect(res.body.data.user.id).toBe('usr_merchant_1');
      expect(res.headers['set-cookie']).toBeDefined();

      expect(mockService.impersonateUser).toHaveBeenCalledWith(
        'usr_superadmin',
        'usr_merchant_1',
        {
          reason: 'Investigating stamp balance discrepancy',
          durationMinutes: 45,
        },
        expect.any(Object),
      );
    });

    it('allows stopping an active impersonation session and clears cookie', async () => {
      const app = buildTestApp(
        targetMerchantUser,
        mockService as unknown as ImpersonationService,
        impersonatedSession,
      );

      const res = await request(app).post('/api/v1/admin/impersonate/stop').expect(200);

      expect(res.body.data.success).toBe(true);
      expect(mockService.stopImpersonating).toHaveBeenCalledWith(
        'tok_impersonated_session',
        'usr_merchant_1',
      );
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('sets Secure flag on impersonation session cookie in production and clears with matching attributes (SEC-08)', async () => {
      const prodStartApp = buildTestApp(
        superadminUser,
        mockService as unknown as ImpersonationService,
        regularSession,
        'production',
      );

      const startRes = await request(prodStartApp)
        .post('/api/v1/admin/impersonate/usr_merchant_1')
        .send({ reason: 'Production support investigation' })
        .expect(200);

      const startCookies = startRes.headers['set-cookie'] as unknown as string[];
      expect(
        startCookies.some((c) => c.includes('tany.session_token=') && c.includes('; Secure')),
      ).toBe(true);

      const prodStopApp = buildTestApp(
        targetMerchantUser,
        mockService as unknown as ImpersonationService,
        impersonatedSession,
        'production',
      );

      const stopRes = await request(prodStopApp).post('/api/v1/admin/impersonate/stop').expect(200);
      const stopCookies = stopRes.headers['set-cookie'] as unknown as string[];
      expect(
        stopCookies.some((c) => c.includes('tany.session_token=;') && c.includes('; Secure')),
      ).toBe(true);
    });
  });
});
