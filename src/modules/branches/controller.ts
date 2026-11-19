import { type Request, type Response, type NextFunction } from 'express';
import { branchesService as defaultService, type BranchesService } from './service.js';
import { listBranchesQuerySchema } from './schemas.js';

export function createListBranchesHandler(service: BranchesService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = listBranchesQuerySchema.parse(req.query);
      const result = await service.listBranches(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createGetBranchHandler(service: BranchesService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branch = await service.getBranch(req.params.id as string);
      res.status(200).json({ data: branch });
    } catch (error) {
      next(error);
    }
  };
}

export function createCreateBranchHandler(service: BranchesService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branch = await service.createBranch(req.body);
      res.status(201).json({ data: branch });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateBranchHandler(service: BranchesService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branch = await service.updateBranch(req.params.id as string, req.body);
      res.status(200).json({ data: branch });
    } catch (error) {
      next(error);
    }
  };
}

export function createDeactivateBranchHandler(service: BranchesService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const branch = await service.deactivateBranch(req.params.id as string);
      res.status(200).json({ data: branch });
    } catch (error) {
      next(error);
    }
  };
}

export const listBranchesHandler = createListBranchesHandler();
export const getBranchHandler = createGetBranchHandler();
export const createBranchHandler = createCreateBranchHandler();
export const updateBranchHandler = createUpdateBranchHandler();
export const deactivateBranchHandler = createDeactivateBranchHandler();
