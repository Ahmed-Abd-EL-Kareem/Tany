import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError } from '@/platform/errors.js';
import { buildPaginationMeta } from '@/platform/pagination.js';
import { requireTenantContext } from '@/platform/tenant-context.js';
import { complianceService as defaultService, type ComplianceService } from './service.js';
import { publicCardParamSchema, listPrivacyRequestsQuerySchema } from './schemas.js';

export function createPublicDataRequestHandler(service: ComplianceService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = publicCardParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid card public ID', parsed.error.flatten());
      }

      const created = await service.submitPublicDataRequest(parsed.data.publicId, req.body, {
        ipAddress: req.ip,
      });

      res.status(201).json({ data: created });
    } catch (error) {
      next(error);
    }
  };
}

export function createListPrivacyRequestsHandler(service: ComplianceService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = listPrivacyRequestsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }

      const tenant = requireTenantContext();
      const { items, total, page, limit } = await service.listRequests(
        tenant.businessId,
        parsed.data,
      );

      const meta = buildPaginationMeta(total, { page, limit });
      res.status(200).json({ data: items, meta });
    } catch (error) {
      next(error);
    }
  };
}

export function createHandlePrivacyRequestHandler(service: ComplianceService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenant = requireTenantContext();
      const result = await service.handleRequest(tenant, req.body);
      const statusCode = 'requestId' in req.body ? 200 : 201;

      res.status(statusCode).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const publicDataRequestHandler = createPublicDataRequestHandler();
export const listPrivacyRequestsHandler = createListPrivacyRequestsHandler();
export const handlePrivacyRequestHandler = createHandlePrivacyRequestHandler();
