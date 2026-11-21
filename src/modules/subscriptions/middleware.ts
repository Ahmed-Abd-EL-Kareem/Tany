import { type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { getTenantContext } from '@/platform/tenant-context.js';
import { ForbiddenError } from '@/platform/errors.js';
import {
  subscriptionPlanLimitChecker,
  type SubscriptionPlanLimitChecker,
} from './limits-enforcer.js';

export function requireFeature(
  feature: string,
  checker: SubscriptionPlanLimitChecker = subscriptionPlanLimitChecker,
): RequestHandler {
  return async (_req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const context = getTenantContext();
      if (!context?.businessId) {
        throw new ForbiddenError('Tenant context required');
      }

      // Bypass subscription feature check for platform-level superadmin requests
      if (context.role === 'superadmin' && context.businessId === 'platform') {
        next();
        return;
      }

      await checker.checkFeature(context.businessId, feature);
      next();
    } catch (err) {
      next(err);
    }
  };
}
