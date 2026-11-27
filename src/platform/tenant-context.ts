import { AsyncLocalStorage } from 'node:async_hooks';
import { UnauthorizedError } from './errors.js';

export type TenantRole = 'owner' | 'manager' | 'employee' | 'superadmin' | string;

export interface TenantContext {
  userId: string;
  businessId: string;
  role: TenantRole;
  branchIds: string[];
  timezone?: string;
}

const tenantStorage = new AsyncLocalStorage<TenantContext>();

/**
 * Executes a callback within a scoped tenant context.
 * Asynchronous calls within the callback inherit this context automatically.
 */
export function runWithTenantContext<T>(context: TenantContext, fn: () => T): T {
  return tenantStorage.run(context, fn);
}

/**
 * Returns the current tenant context if present.
 */
export function getTenantContext(): TenantContext | undefined {
  return tenantStorage.getStore();
}

/**
 * Returns the current tenant context or throws UnauthorizedError if missing.
 */
export function requireTenantContext(): TenantContext {
  const context = getTenantContext();
  if (!context) {
    throw new UnauthorizedError('Tenant context is required but was not found');
  }
  return context;
}
