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
