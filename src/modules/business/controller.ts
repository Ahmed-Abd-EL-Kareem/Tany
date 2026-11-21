import { type Request, type Response, type NextFunction } from 'express';
import { businessService as defaultBusinessService, type BusinessService } from './service.js';

export function createGetBusinessHandler(service: BusinessService = defaultBusinessService) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const business = await service.getProfile();
      res.status(200).json({ data: business });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateBusinessHandler(service: BusinessService = defaultBusinessService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const business = await service.updateProfile(req.body);
      res.status(200).json({ data: business });
    } catch (error) {
      next(error);
    }
  };
}

export const getBusinessHandler = createGetBusinessHandler();
export const updateBusinessHandler = createUpdateBusinessHandler();

export function createAdminSuspendBusinessHandler(
  service: BusinessService = defaultBusinessService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.params.id as string;
      const actorId = req.user?.id ?? 'system';
      const reason = req.body?.reason;
      const business = await service.suspendBusiness(id, actorId, reason);
      res.status(200).json({ data: business });
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminReactivateBusinessHandler(
  service: BusinessService = defaultBusinessService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.params.id as string;
      const actorId = req.user?.id ?? 'system';
      const business = await service.reactivateBusiness(id, actorId);
      res.status(200).json({ data: business });
    } catch (error) {
      next(error);
    }
  };
}

export const adminSuspendBusinessHandler = createAdminSuspendBusinessHandler();
export const adminReactivateBusinessHandler = createAdminReactivateBusinessHandler();
