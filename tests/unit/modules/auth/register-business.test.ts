import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { registerBusiness } from '@/modules/auth/register-business.js';
import { authRouter } from '@/modules/auth/routes.js';
import { errorHandler } from '@/middleware/error-handler.js';
import { TypedEventBus } from '@/platform/events.js';
import { ConflictError } from '@/platform/errors.js';
import * as schema from '@/db/schema/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

describe('Auth Module / registerBusiness Service & Route', () => {
  let testEventBus: TypedEventBus;

  beforeEach(() => {
    testEventBus = new TypedEventBus();
    vi.clearAllMocks();
  });

  describe('registerBusiness Service', () => {
    it('creates user, account, org, member, business, branch and emits business.registered event', async () => {
      const inserts: Record<string, Record<string, unknown>[]> = {
        user: [],
        account: [],
        organization: [],
        member: [],
        businesses: [],
        branches: [],
      };

      const mockDb = {
        transaction: vi.fn().mockImplementation(async (callback) => {
          const tx = {
            select: vi.fn().mockReturnValue({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([]), // No existing email, no existing slug
                }),
              }),
            }),
            insert: (table: unknown) => ({
              values: (val: Record<string, unknown>) => {
                let tableName = 'unknown';
                if (table === schema.user) tableName = 'user';
                if (table === schema.account) tableName = 'account';
                if (table === schema.organization) tableName = 'organization';
                if (table === schema.member) tableName = 'member';
                if (table === schema.businesses) tableName = 'businesses';
                if (table === schema.branches) tableName = 'branches';

                inserts[tableName].push(val);
                return {
                  returning: () => Promise.resolve([val]),
                };
              },
            }),
          };
          return callback(tx);
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      const result = await registerBusiness(
        {
          businessName: 'Al-Aseel Cafe',
          ownerName: 'Ahmed Hassan',
          email: 'ahmed@alaseel.eg',
          password: 'StrongPassword123!',
        },
        {
          db: mockDb,
          eventBus: testEventBus,
        },
      );

      // Verify return shape
      expect(result.data.user.email).toBe('ahmed@alaseel.eg');
      expect(result.data.user.name).toBe('Ahmed Hassan');
      expect(result.data.business.name).toBe('Al-Aseel Cafe');
      expect(result.data.business.slug).toBe('al-aseel-cafe');
      expect(result.data.business.status).toBe('active');
      expect(result.data.branch.name).toBe('الفرع الرئيسي');
      expect(result.data.branch.slug).toBe('main');

      // Verify database insertions
      expect(inserts.user.length).toBe(1);
      expect(inserts.account.length).toBe(1);
      expect(inserts.account[0].providerId).toBe('credential');
      expect(inserts.organization.length).toBe(1);
      expect(inserts.member.length).toBe(1);
      expect(inserts.member[0].role).toBe('owner');
      expect(inserts.businesses.length).toBe(1);
      expect(inserts.branches.length).toBe(1);

      // Verify event was emitted once with exact payload
      expect(emitSpy).toHaveBeenCalledTimes(1);
      expect(emitSpy).toHaveBeenCalledWith('business.registered', {
        businessId: result.data.business.id,
        ownerId: result.data.user.id,
        name: 'Al-Aseel Cafe',
        slug: 'al-aseel-cafe',
      });
    });

    it('throws ConflictError and aborts transaction if user email already exists', async () => {
      const mockDb = {
        transaction: vi.fn().mockImplementation(async (callback) => {
          const tx = {
            select: vi.fn().mockReturnValue({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([{ id: 'existing-user-123' }]),
                }),
              }),
            }),
            insert: vi.fn(),
          };
          return callback(tx);
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      await expect(
        registerBusiness(
          {
            businessName: 'Coffee Hub',
            ownerName: 'Omar Khaled',
            email: 'omar@hub.eg',
            password: 'Password123!',
          },
          {
            db: mockDb,
            eventBus: testEventBus,
          },
        ),
      ).rejects.toThrow(ConflictError);

      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('does not emit event if transaction fails or rolls back', async () => {
      const mockDb = {
        transaction: vi.fn().mockImplementation(async () => {
          throw new Error('Database connection dropped');
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const emitSpy = vi.spyOn(testEventBus, 'emit');

      await expect(
        registerBusiness(
          {
            businessName: 'Failing Shop',
            ownerName: 'Test Owner',
            email: 'test@fail.eg',
            password: 'Password123!',
          },
          {
            db: mockDb,
            eventBus: testEventBus,
          },
        ),
      ).rejects.toThrow('Database connection dropped');

      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('resolves slug collision with incremented suffix during registration', async () => {
      const insertedBusiness: Record<string, unknown>[] = [];
      let checkCount = 0;

      const customDb = {
        transaction: vi.fn().mockImplementation(async (callback) => {
          const tx = {
            select: vi.fn().mockReturnValue({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockImplementation(() => {
                    checkCount++;
                    // First check is email (not exists -> [])
                    if (checkCount === 1) return Promise.resolve([]);
                    // Second check is org slug 'coffee-corner' (exists -> [1])
                    if (checkCount === 2) return Promise.resolve([{ id: 'existing-org' }]);
                    // Subsequent candidate checks return free -> []
                    return Promise.resolve([]);
                  }),
                }),
              }),
            }),
            insert: (table: unknown) => ({
              values: (val: Record<string, unknown>) => {
                if (table === schema.businesses) insertedBusiness.push(val);
                return {
                  returning: () => Promise.resolve([val]),
                };
              },
            }),
          };
          return callback(tx);
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const result = await registerBusiness(
        {
          businessName: 'Coffee Corner',
          ownerName: 'Ali',
          email: 'ali@corner.eg',
          password: 'Password123!',
        },
        {
          db: customDb,
          eventBus: testEventBus,
        },
      );

      expect(result.data.business.slug).toBe('coffee-corner-2');
    });
  });

  describe('HTTP POST /api/v1/auth/register-business Route', () => {
    function createTestApp() {
      const app = express();
      app.use(express.json());
      app.use('/api/v1', authRouter);
      app.use(errorHandler);
      return app;
    }

    it('rejects request with invalid email format', async () => {
      const app = createTestApp();
      const res = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Test Biz',
        ownerName: 'Test Owner',
        email: 'invalid-email-address',
        password: 'Password123!',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects request with password shorter than 8 characters', async () => {
      const app = createTestApp();
      const res = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Test Biz',
        ownerName: 'Test Owner',
        email: 'valid@test.eg',
        password: 'short',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects request with unrecognized extra fields (strict schema validation)', async () => {
      const app = createTestApp();
      const res = await request(app).post('/api/v1/auth/register-business').send({
        businessName: 'Test Biz',
        ownerName: 'Test Owner',
        email: 'valid@test.eg',
        password: 'Password123!',
        maliciousField: 'exploit',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });
});
