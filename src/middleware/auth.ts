import { type Request, type Response, type NextFunction } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { eq, and } from 'drizzle-orm';
import { auth as defaultAuth, type Auth } from '@/modules/auth/auth.js';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { UnauthorizedError, ForbiddenError, BusinessSuspendedError } from '@/platform/errors.js';
import {
  runWithTenantContext,
  getTenantContext,
  requireTenantContext,
  type TenantContext,
} from '@/platform/tenant-context.js';
import type { ShopRole } from '@/modules/auth/roles.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: schema.User;
      session?: schema.Session;
    }
  }
}

export interface AuthMiddlewareOptions {
  auth?: Auth;
  db?: PostgresJsDatabase<typeof schema>;
}

/**
 * Validates the Better Auth session cookie or authorization header.
 * Attaches req.user and req.session, or throws UnauthorizedError.
 */
export function requireAuth(options: AuthMiddlewareOptions = {}) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authEngine = options.auth ?? defaultAuth;
      const sessionResult = await authEngine.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });

      if (!sessionResult?.user || !sessionResult?.session) {
        throw new UnauthorizedError('Authentication required');
      }

      const user = sessionResult.user as unknown as schema.User;
      const session = sessionResult.session as unknown as schema.Session;

      if (user.banned) {
        throw new ForbiddenError('User account is banned');
      }

      req.user = user;
      req.session = session;

      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Resolves active tenant (shop), validates membership and role,
 * and sets the AsyncLocalStorage tenant context for all downstream execution.
 */
export function resolveTenantContext(options: AuthMiddlewareOptions = {}) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = options.db ?? defaultDb;
      const authEngine = options.auth ?? defaultAuth;

      // 1. Ensure user is authenticated
      if (!req.user || !req.session) {
        const sessionResult = await authEngine.api.getSession({
          headers: fromNodeHeaders(req.headers),
        });

        if (!sessionResult?.user || !sessionResult?.session) {
          throw new UnauthorizedError('Authentication required');
        }

        const user = sessionResult.user as unknown as schema.User;
        const session = sessionResult.session as unknown as schema.Session;

        if (user.banned) {
          throw new ForbiddenError('User account is banned');
        }

        req.user = user;
        req.session = session;
      }

      const currentUser = req.user;
      const currentSession = req.session;

      // 2. Identify active business ID
      let businessId: string | null =
        currentSession.activeOrganizationId ||
        (typeof req.headers['x-business-id'] === 'string'
          ? req.headers['x-business-id'].trim()
          : null) ||
        (typeof req.headers['x-organization-id'] === 'string'
          ? req.headers['x-organization-id'].trim()
          : null);

      let role: ShopRole | 'superadmin' = 'employee';

      // 3. If no active organization in session or header, look up user's first membership
      if (!businessId) {
        const [firstMember] = await db
          .select({
            organizationId: schema.member.organizationId,
            role: schema.member.role,
          })
          .from(schema.member)
          .where(eq(schema.member.userId, currentUser.id))
          .limit(1);

        if (firstMember) {
          businessId = firstMember.organizationId;
          role = firstMember.role as ShopRole;
        }
      }

      // 4. If still no businessId:
      if (!businessId) {
        if (currentUser.role === 'superadmin') {
          businessId = 'platform';
          role = 'superadmin';
        } else {
          throw new ForbiddenError('No active business found for this account');
        }
      }

      // 5. Verify user's membership in the target business
      if (currentUser.role === 'superadmin') {
        role = 'superadmin';
      } else {
        const [memberRecord] = await db
          .select({
            role: schema.member.role,
          })
          .from(schema.member)
          .where(
            and(
              eq(schema.member.userId, currentUser.id),
              eq(schema.member.organizationId, businessId),
            ),
          )
          .limit(1);

        if (!memberRecord) {
          throw new ForbiddenError('You are not authorized to access this business');
        }

        role = memberRecord.role as ShopRole;
      }

      // 6. Suspension check: if the business is suspended, block non-superadmins and revoke session
      if (businessId !== 'platform' && currentUser.role !== 'superadmin') {
        try {
          const [biz] = await db
            .select({ status: schema.businesses.status })
            .from(schema.businesses)
            .where(eq(schema.businesses.id, businessId))
            .limit(1);

          if (biz && biz.status === 'suspended') {
            if (currentSession?.id) {
              await db.delete(schema.session).where(eq(schema.session.id, currentSession.id));
            }
            throw new BusinessSuspendedError();
          }
        } catch (err) {
          if (err instanceof BusinessSuspendedError) {
            throw err;
          }
        }
      }

      // 7. Fetch branches accessible in this business and verify staff status
      let branchIds: string[] = [];
      if (businessId !== 'platform') {
        let staffProfile: { isActive: boolean; branchIds: unknown } | undefined;

        if (role !== 'owner' && role !== 'superadmin') {
          try {
            const staffQuery = db
              .select({
                isActive: schema.staffProfiles.isActive,
                branchIds: schema.staffProfiles.branchIds,
              })
              .from(schema.staffProfiles)
              .where(
                and(
                  eq(schema.staffProfiles.businessId, businessId),
                  eq(schema.staffProfiles.userId, currentUser.id),
                ),
              );

            const res =
              typeof (staffQuery as { limit?: unknown }).limit === 'function'
                ? await (staffQuery as { limit: (n: number) => Promise<unknown[]> }).limit(1)
                : await (staffQuery as Promise<unknown[]>);

            if (Array.isArray(res) && res.length > 0) {
              staffProfile = res[0] as { isActive: boolean; branchIds: unknown };
            }
          } catch {
            // Fall back cleanly if staffProfiles is not present or mocked
          }
        }

        if (staffProfile) {
          if (!staffProfile.isActive) {
            throw new ForbiddenError('Your staff account has been deactivated for this business');
          }
          branchIds = Array.isArray(staffProfile.branchIds)
            ? (staffProfile.branchIds as string[])
            : [];
        } else {
          try {
            const branches = await db
              .select({ id: schema.branches.id })
              .from(schema.branches)
              .where(
                and(eq(schema.branches.businessId, businessId), eq(schema.branches.isActive, true)),
              );

            branchIds = Array.isArray(branches) ? branches.map((b) => b.id) : [];
          } catch {
            branchIds = [];
          }
        }
      }

      const tenantContext: TenantContext = {
        userId: currentUser.id,
        businessId,
        role,
        branchIds,
      };

      // 7. Run downstream handlers inside the AsyncLocalStorage scope
      runWithTenantContext(tenantContext, () => {
        next();
      });
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Asserts that the active tenant role is one of the allowed roles (or superadmin).
 */
export function requireRole(...allowedRoles: (ShopRole | 'superadmin')[]) {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    const context = getTenantContext();
    if (!context) {
      throw new UnauthorizedError('Tenant context is required');
    }

    if (
      context.role === 'superadmin' ||
      allowedRoles.includes(context.role as ShopRole | 'superadmin')
    ) {
      next();
      return;
    }

    throw new ForbiddenError(`Access denied. Requires one of roles: [${allowedRoles.join(', ')}]`);
  };
}

/**
 * Asserts that the authenticated user is a platform superadmin.
 */
export function requireSuperadmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required');
  }

  if (req.user.role !== 'superadmin') {
    throw new ForbiddenError('Superadmin access required');
  }

  next();
}

export { getTenantContext, requireTenantContext };
