import { type Request, type Response, type NextFunction } from 'express';
import { adminService as defaultAdminService, type AdminService } from './service.js';
import {
  listAdminBusinessesQuerySchema,
  listAdminAuditLogsQuerySchema,
} from './schemas.js';
import { BadRequestError } from '@/platform/errors.js';

export function createAdminListBusinessesHandler(
  service: AdminService = defaultAdminService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = listAdminBusinessesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }
      const result = await service.listBusinesses(parsed.data);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminGetBusinessDetailsHandler(
  service: AdminService = defaultAdminService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.params.id as string;
      const result = await service.getBusinessDetails(id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminListAuditLogsHandler(
  service: AdminService = defaultAdminService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = listAdminAuditLogsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }
      const result = await service.listAuditLogs(parsed.data);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminGetBusinessAuditLogsHandler(
  service: AdminService = defaultAdminService,
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = req.params.id as string;
      const parsed = listAdminAuditLogsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }
      const result = await service.listAuditLogs({
        ...parsed.data,
        businessId: id,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createAdminGetPlatformStatsHandler(
  service: AdminService = defaultAdminService,
) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await service.getPlatformOverviewStats();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export const adminListBusinessesHandler = createAdminListBusinessesHandler();
export const adminGetBusinessDetailsHandler = createAdminGetBusinessDetailsHandler();
export const adminListAuditLogsHandler = createAdminListAuditLogsHandler();
export const adminGetBusinessAuditLogsHandler = createAdminGetBusinessAuditLogsHandler();
export const adminGetPlatformStatsHandler = createAdminGetPlatformStatsHandler();
