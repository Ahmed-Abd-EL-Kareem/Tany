import { type Request, type Response, type NextFunction } from 'express';
import { brandService as defaultBrandService, type BrandService } from './service.js';

export function createGetBrandHandler(service: BrandService = defaultBrandService) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const brand = await service.getBrand();
      res.status(200).json({ data: brand });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateBrandHandler(service: BrandService = defaultBrandService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const brand = await service.updateBrand(req.body);
      res.status(200).json({ data: brand });
    } catch (error) {
      next(error);
    }
  };
}

export const getBrandHandler = createGetBrandHandler();
export const updateBrandHandler = createUpdateBrandHandler();
