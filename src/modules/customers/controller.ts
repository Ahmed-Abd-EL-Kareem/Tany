import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError } from '@/platform/errors.js';
import { buildPaginationMeta } from '@/platform/pagination.js';
import { requireTenantContext } from '@/platform/tenant-context.js';
import { customersService as defaultService, type CustomersService } from './service.js';
import { listCustomersQuerySchema, customerParamSchema } from './schemas.js';

export function createListCustomersHandler(service: CustomersService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = listCustomersQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }

      const tenant = requireTenantContext();
      const { page, limit, search } = parsed.data;
      const { items, total } = await service.listCustomers(tenant.businessId, {
        page,
        limit,
        search,
      });

      const meta = buildPaginationMeta(total, { page, limit });
      res.status(200).json({ data: items, meta });
    } catch (error) {
      next(error);
    }
  };
}

export function createGetCustomerHandler(service: CustomersService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = customerParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid customer ID', parsed.error.flatten());
      }

      const tenant = requireTenantContext();
      const customer = await service.getCustomer(tenant.businessId, parsed.data.id);
      res.status(200).json({ data: customer });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateCustomerHandler(service: CustomersService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = customerParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid customer ID', parsed.error.flatten());
      }

      const tenant = requireTenantContext();
      const updated = await service.updateCustomer(tenant.businessId, parsed.data.id, req.body);
      res.status(200).json({ data: updated });
    } catch (error) {
      next(error);
    }
  };
}

export function createExportCustomersHandler(service: CustomersService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenant = requireTenantContext();
      const csv = await service.exportCustomersCsv(tenant.businessId);
      const dateStr = new Date().toISOString().split('T')[0];

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="customers-${dateStr}.csv"`);
      res.status(200).send(csv);
    } catch (error) {
      next(error);
    }
  };
}

export const listCustomersHandler = createListCustomersHandler();
export const getCustomerHandler = createGetCustomerHandler();
export const updateCustomerHandler = createUpdateCustomerHandler();
export const exportCustomersHandler = createExportCustomersHandler();
