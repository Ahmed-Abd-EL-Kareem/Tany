import { describe, it, expect, vi } from 'vitest';
import {
  validateSuperadminPassword,
  seedSuperadmin,
} from '@/modules/auth/superadmin.js';
import { AppError } from '@/platform/errors.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';

describe('Superadmin Seed and Password Validation', () => {
  describe('validateSuperadminPassword', () => {
    it('throws AppError if password is missing or empty', () => {
      expect(() => validateSuperadminPassword('')).toThrow(AppError);
      expect(() => validateSuperadminPassword('   ')).toThrow(AppError);
      expect(() =>
        validateSuperadminPassword(null as unknown as string),
      ).toThrow(AppError);
      expect(() =>
        validateSuperadminPassword(undefined as unknown as string),
      ).toThrow(AppError);
    });

    it('throws AppError if password is shorter than 8 characters', () => {
      expect(() => validateSuperadminPassword('short')).toThrow(AppError);
      expect(() => validateSuperadminPassword('1234567')).toThrow(AppError);
    });

    it('passes without error when password is at least 8 characters long', () => {
      expect(() => validateSuperadminPassword('12345678')).not.toThrow();
      expect(() =>
        validateSuperadminPassword('secure_superadmin_password_123!'),
      ).not.toThrow();
    });
  });

  describe('seedSuperadmin idempotency and execution', () => {
    it('creates superadmin user when user does not exist', async () => {
      const insertedUsers: unknown[] = [];
      const insertedAccounts: unknown[] = [];

      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        transaction: vi.fn().mockImplementation(async (callback) => {
          const tx = {
            insert: (table: unknown) => ({
              values: (val: unknown) => {
                if (table === schema.user) insertedUsers.push(val);
                if (table === schema.account) insertedAccounts.push(val);
                return Promise.resolve();
              },
            }),
          };
          return callback(tx);
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const result = await seedSuperadmin({
        db: mockDb,
        email: 'admin@tany.local',
        password: 'valid_password_123!',
      });

      expect(result.created).toBe(true);
      expect(result.userId).toBeDefined();
      expect(insertedUsers.length).toBe(1);
      expect(insertedAccounts.length).toBe(1);
      expect((insertedUsers[0] as { role: string }).role).toBe('superadmin');
    });

    it('is idempotent and makes no inserts when superadmin already exists', async () => {
      const existingUser = {
        id: 'existing-superadmin-uuid',
        email: 'admin@tany.local',
        role: 'superadmin',
      };

      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([existingUser]),
            }),
          }),
        }),
        transaction: vi.fn(),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const result = await seedSuperadmin({
        db: mockDb,
        email: 'admin@tany.local',
        password: 'valid_password_123!',
      });

      expect(result.created).toBe(false);
      expect(result.userId).toBe('existing-superadmin-uuid');
      expect(result.message).toContain('already exists');
      expect(mockDb.transaction).not.toHaveBeenCalled();
    });

    it('elevates existing user to superadmin if role was user', async () => {
      const existingRegularUser = {
        id: 'regular-user-uuid',
        email: 'admin@tany.local',
        role: 'user',
      };

      const mockUpdateSet = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      });

      const mockDb = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([existingRegularUser]),
            }),
          }),
        }),
        update: vi.fn().mockReturnValue({
          set: mockUpdateSet,
        }),
      } as unknown as PostgresJsDatabase<typeof schema>;

      const result = await seedSuperadmin({
        db: mockDb,
        email: 'admin@tany.local',
        password: 'valid_password_123!',
      });

      expect(result.created).toBe(false);
      expect(result.userId).toBe('regular-user-uuid');
      expect(result.message).toContain('updated with superadmin role');
      expect(mockDb.update).toHaveBeenCalled();
    });
  });
});
