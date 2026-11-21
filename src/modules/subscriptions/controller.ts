import { type Request, type Response, type NextFunction } from 'express';
import {
  subscriptionsService as defaultService,
  type SubscriptionsService,
} from './service.js';
import {
  createPlanBodySchema,
  updatePlanBodySchema,
  activateSubscriptionBodySchema,
  cancelSubscriptionBodySchema,
} from './schemas.js';
import { requireTenantContext } from '@/platform/tenant-context.js';

export function createGetPlansHandler(service: SubscriptionsService = defaultService) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const plans = await service.listActivePlans();
      res.status(200).json({ data: plans });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminListPlansHandler(service: SubscriptionsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      let isActive: boolean | undefined;
      if (req.query.isActive !== undefined) {
        isActive = req.query.isActive === 'true';
      }

      const plans = await service.listAllPlans({ isActive });
      res.status(200).json({ data: plans });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminGetPlanHandler(service: SubscriptionsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const plan = await service.getPlanById(req.params.id as string);
      res.status(200).json({ data: plan });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminCreatePlanHandler(service: SubscriptionsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = createPlanBodySchema.parse(req.body);
      const plan = await service.createPlan(body);
      res.status(201).json({ data: plan });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminUpdatePlanHandler(service: SubscriptionsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = updatePlanBodySchema.parse(req.body);
      const plan = await service.updatePlan(req.params.id as string, body);
      res.status(200).json({ data: plan });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminDeletePlanHandler(service: SubscriptionsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await service.deletePlan(req.params.id as string);
      res.status(200).json({ message: 'Plan deleted successfully' });
    } catch (error) {
      next(error);
    }
  };
}

export function createGetCurrentSubscriptionHandler(
  service: SubscriptionsService = defaultService,
) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const context = requireTenantContext();
      const subscription = await service.getCurrentSubscription(context.businessId);
      res.status(200).json({ data: subscription });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminActivateSubscriptionHandler(
  service: SubscriptionsService = defaultService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const businessId = req.params.id as string;
      const body = activateSubscriptionBodySchema.parse(req.body);
      const subscription = await service.activateOrExtendSubscription(businessId, body);
      res.status(200).json({ data: subscription });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminGetBusinessSubscriptionHandler(
  service: SubscriptionsService = defaultService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const businessId = req.params.id as string;
      const subscription = await service.getCurrentSubscription(businessId);
      res.status(200).json({ data: subscription });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminCancelSubscriptionHandler(
  service: SubscriptionsService = defaultService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const businessId = req.params.id as string;
      const body = cancelSubscriptionBodySchema.parse(req.body ?? {});
      const subscription = await service.cancelSubscription(businessId, body.reason);
      res.status(200).json({ data: subscription });
    } catch (error) {
      next(error);
    }
  };
}

export const getPlansHandler = createGetPlansHandler();
export const adminListPlansHandler = createAdminListPlansHandler();
export const adminGetPlanHandler = createAdminGetPlanHandler();
export const adminCreatePlanHandler = createAdminCreatePlanHandler();
export const adminUpdatePlanHandler = createAdminUpdatePlanHandler();
export const adminDeletePlanHandler = createAdminDeletePlanHandler();

export const getCurrentSubscriptionHandler = createGetCurrentSubscriptionHandler();
export const adminActivateSubscriptionHandler = createAdminActivateSubscriptionHandler();
export const adminGetBusinessSubscriptionHandler = createAdminGetBusinessSubscriptionHandler();
export const adminCancelSubscriptionHandler = createAdminCancelSubscriptionHandler();
