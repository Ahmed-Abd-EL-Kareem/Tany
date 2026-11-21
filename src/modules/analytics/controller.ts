import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError, ForbiddenError } from '@/platform/errors.js';
import { buildPaginationMeta } from '@/platform/pagination.js';
import { requireTenantContext } from '@/platform/tenant-context.js';
import {
  analyticsService as defaultService,
  type AnalyticsService,
} from './service.js';
import {
  overviewQuerySchema,
  visitsQuerySchema,
  inactiveCustomersQuerySchema,
  staffPerformanceQuerySchema,
  rewardStatisticsQuerySchema,
  branchComparisonQuerySchema,
} from './schemas.js';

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

export function createGetInactiveCustomersHandler(
  service: AnalyticsService = defaultService,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = inactiveCustomersQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError(
          'Invalid query parameters',
          parsed.error.flatten(),
        );
      }

      const tenant = requireTenantContext();
      const {
        inactiveDays,
        stampsToReward,
        branchId,
        page,
        limit,
        sortBy,
        sortOrder,
      } = parsed.data;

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

      const { items, total } = await service.getInactiveCustomers({
        businessId: tenant.businessId,
        inactiveDays,
        stampsToReward,
        branchId,
        allowedBranchIds:
          tenant.role === 'manager' && !branchId
            ? tenant.branchIds
            : undefined,
        page,
        limit,
        sortBy,
        sortOrder,
      });

      const meta = buildPaginationMeta(total, { page, limit });
      res.status(200).json({ data: items, meta });
    } catch (error) {
      next(error);
    }
  };
}

export const getInactiveCustomersHandler = createGetInactiveCustomersHandler();

export function createGetStaffPerformanceHandler(
  service: AnalyticsService = defaultService,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = staffPerformanceQuerySchema.safeParse(req.query);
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

      const result = await service.getStaffPerformance({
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

export const getStaffPerformanceHandler = createGetStaffPerformanceHandler();

export function createGetRewardStatisticsHandler(
  service: AnalyticsService = defaultService,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = rewardStatisticsQuerySchema.safeParse(req.query);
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

      const result = await service.getRewardStatistics({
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

export const getRewardStatisticsHandler = createGetRewardStatisticsHandler();

export function createGetBranchComparisonHandler(
  service: AnalyticsService = defaultService,
) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = branchComparisonQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError(
          'Invalid query parameters',
          parsed.error.flatten(),
        );
      }

      const tenant = requireTenantContext();
      const { period, startDate, endDate } = parsed.data;

      const result = await service.getBranchComparison({
        businessId: tenant.businessId,
        period,
        startDate,
        endDate,
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getBranchComparisonHandler = createGetBranchComparisonHandler();
