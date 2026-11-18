import { describe, it, expect } from 'vitest';
import {
  runWithTenantContext,
  getTenantContext,
  requireTenantContext,
  type TenantContext,
} from '@/platform/tenant-context.js';
import { UnauthorizedError } from '@/platform/errors.js';

describe('Platform / Tenant Context (AsyncLocalStorage)', () => {
  it('returns undefined outside of any active tenant context', () => {
    expect(getTenantContext()).toBeUndefined();
  });

  it('throws UnauthorizedError when requireTenantContext is called without an active context', () => {
    expect(() => requireTenantContext()).toThrow(UnauthorizedError);
  });

  it('provides scoped tenant context within runWithTenantContext', () => {
    const mockContext: TenantContext = {
      userId: 'usr_test_1',
      businessId: 'biz_test_1',
      role: 'owner',
      branchIds: ['brn_1', 'brn_2'],
    };

    runWithTenantContext(mockContext, () => {
      const current = getTenantContext();
      expect(current).toEqual(mockContext);
      expect(requireTenantContext()).toEqual(mockContext);
    });

    // Cleaned up after execution
    expect(getTenantContext()).toBeUndefined();
  });

  it('preserves context across asynchronous call chains', async () => {
    const mockContext: TenantContext = {
      userId: 'usr_async',
      businessId: 'biz_async',
      role: 'manager',
      branchIds: ['brn_async'],
    };

    await runWithTenantContext(mockContext, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(getTenantContext()).toEqual(mockContext);

      await Promise.all([
        (async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          expect(getTenantContext()?.userId).toBe('usr_async');
        })(),
        (async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          expect(getTenantContext()?.role).toBe('manager');
        })(),
      ]);
    });

    expect(getTenantContext()).toBeUndefined();
  });

  it('keeps concurrent asynchronous contexts strictly isolated without leakage', async () => {
    const contextA: TenantContext = {
      userId: 'usr_A',
      businessId: 'biz_A',
      role: 'owner',
      branchIds: ['brn_A'],
    };

    const contextB: TenantContext = {
      userId: 'usr_B',
      businessId: 'biz_B',
      role: 'employee',
      branchIds: ['brn_B'],
    };

    const runA = runWithTenantContext(contextA, async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        expect(getTenantContext()?.businessId).toBe('biz_A');
      }
      return getTenantContext()?.businessId;
    });

    const runB = runWithTenantContext(contextB, async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        expect(getTenantContext()?.businessId).toBe('biz_B');
      }
      return getTenantContext()?.businessId;
    });

    const [resultA, resultB] = await Promise.all([runA, runB]);
    expect(resultA).toBe('biz_A');
    expect(resultB).toBe('biz_B');
  });
});
