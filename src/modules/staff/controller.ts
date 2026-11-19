import { type Request, type Response, type NextFunction } from 'express';
import { staffService as defaultStaffService, type StaffService } from './service.js';
import { listStaffQuerySchema } from './schemas.js';

export function createListStaffHandler(service: StaffService = defaultStaffService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = listStaffQuerySchema.parse(req.query);
      const result = await service.listStaff(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createGetStaffHandler(service: StaffService = defaultStaffService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const staff = await service.getStaff(req.params.id as string);
      res.status(200).json({ data: staff });
    } catch (error) {
      next(error);
    }
  };
}

export function createCreateStaffHandler(service: StaffService = defaultStaffService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const staff = await service.createStaff(req.body);
      res.status(201).json({ data: staff });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateStaffHandler(service: StaffService = defaultStaffService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const staff = await service.updateStaff(req.params.id as string, req.body);
      res.status(200).json({ data: staff });
    } catch (error) {
      next(error);
    }
  };
}

export function createDeactivateStaffHandler(service: StaffService = defaultStaffService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const staff = await service.deactivateStaff(req.params.id as string);
      res.status(200).json({ data: staff });
    } catch (error) {
      next(error);
    }
  };
}

export function createResetPasswordHandler(service: StaffService = defaultStaffService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await service.resetPassword(req.params.id as string, req.body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export const listStaffHandler = createListStaffHandler();
export const getStaffHandler = createGetStaffHandler();
export const createStaffHandler = createCreateStaffHandler();
export const updateStaffHandler = createUpdateStaffHandler();
export const deactivateStaffHandler = createDeactivateStaffHandler();
export const resetStaffPasswordHandler = createResetPasswordHandler();
