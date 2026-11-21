import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError, ForbiddenError } from '@/platform/errors.js';
import { requireTenantContext } from '@/platform/tenant-context.js';
import {
  analyticsService as defaultService,
  type AnalyticsService,
} from './service.js';
import { overviewQuerySchema, visitsQuerySchema } from './schemas.js';

export function createGetOverviewHandler(
  service: AnalyticsService = defaultService,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = overviewQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError(
          'Invalid query parameters',
          parsed.error.flatten(),
        );
      }

      const tenant = requireTenantContext();
      const { period, startDate, endDate, branchId } = parsed.data;

      // Enforce branch access rules
      if (tenant.role === 'manager') {
        if (branchId) {
          if (!tenant.branchIds.includes(branchId)) {
            throw new ForbiddenError(
              'You do not have access to view analytics for this branch',
            );
          }
        }
      }

      const result = await service.getOverviewKpis({
        businessId: tenant.businessId,
        period,
        startDate,
        endDate,
        branchId,
        allowedBranchIds:
          tenant.role === 'manager' && !branchId
            ? tenant.branchIds
            : undefined,
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getOverviewHandler = createGetOverviewHandler();

export function createGetVisitsHandler(
  service: AnalyticsService = defaultService,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = visitsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError(
          'Invalid query parameters',
          parsed.error.flatten(),
        );
      }

      const tenant = requireTenantContext();
      const { interval, period, startDate, endDate, branchId, timezone } =
        parsed.data;

      // Enforce branch access rules
      if (tenant.role === 'manager') {
        if (branchId) {
          if (!tenant.branchIds.includes(branchId)) {
            throw new ForbiddenError(
              'You do not have access to view analytics for this branch',
            );
          }
        }
      }

      const result = await service.getVisitsOverTime({
        businessId: tenant.businessId,
        interval,
        period,
        startDate,
        endDate,
        branchId,
        allowedBranchIds:
          tenant.role === 'manager' && !branchId
            ? tenant.branchIds
            : undefined,
        timezone,
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getVisitsHandler = createGetVisitsHandler();
