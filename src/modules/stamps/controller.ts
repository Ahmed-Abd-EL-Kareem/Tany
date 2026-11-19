import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError } from '@/platform/errors.js';
import { requireTenantContext } from '@/platform/tenant-context.js';
import { stampsService as defaultService, type StampsService } from './service.js';
import {
  createStampBodySchema,
  createRedemptionBodySchema,
  voidStampParamsSchema,
  voidStampBodySchema,
  listTransactionsQuerySchema,
} from './schemas.js';

export function createStampsHandler(service: StampsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createStampBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Validation failed', parsed.error.flatten());
      }

      // Check for idempotency key in body or header
      const headerKey = req.headers['idempotency-key'];
      const idempotencyKey =
        parsed.data.idempotencyKey ||
        (typeof headerKey === 'string' && headerKey.trim().length > 0
          ? headerKey.trim()
          : undefined);

      if (!idempotencyKey || idempotencyKey.length < 8) {
        throw new BadRequestError(
          'Idempotency key is required (in request body or Idempotency-Key header, min 8 chars)',
        );
      }

      const tenant = requireTenantContext();
      const result = await service.issueStamps(tenant, {
        ...parsed.data,
        idempotencyKey,
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const stampsHandler = createStampsHandler();

export function createRedemptionsHandler(service: StampsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createRedemptionBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Validation failed', parsed.error.flatten());
      }

      // Check for idempotency key in body or header
      const headerKey = req.headers['idempotency-key'];
      const idempotencyKey =
        parsed.data.idempotencyKey ||
        (typeof headerKey === 'string' && headerKey.trim().length > 0
          ? headerKey.trim()
          : undefined);

      if (!idempotencyKey || idempotencyKey.length < 8) {
        throw new BadRequestError(
          'Idempotency key is required (in request body or Idempotency-Key header, min 8 chars)',
        );
      }

      const tenant = requireTenantContext();
      const result = await service.redeemReward(tenant, {
        ...parsed.data,
        idempotencyKey,
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const redemptionsHandler = createRedemptionsHandler();

export function createVoidStampHandler(service: StampsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const paramsParsed = voidStampParamsSchema.safeParse(req.params);
      if (!paramsParsed.success) {
        throw new BadRequestError('Invalid route parameters', paramsParsed.error.flatten());
      }

      const bodyParsed = voidStampBodySchema.safeParse(req.body);
      if (!bodyParsed.success) {
        throw new BadRequestError('Validation failed', bodyParsed.error.flatten());
      }

      // Check for idempotency key in body or header
      const headerKey = req.headers['idempotency-key'];
      const idempotencyKey =
        bodyParsed.data.idempotencyKey ||
        (typeof headerKey === 'string' && headerKey.trim().length > 0
          ? headerKey.trim()
          : undefined);

      if (!idempotencyKey || idempotencyKey.length < 8) {
        throw new BadRequestError(
          'Idempotency key is required (in request body or Idempotency-Key header, min 8 chars)',
        );
      }

      const tenant = requireTenantContext();
      const result = await service.voidStampTransaction(tenant, paramsParsed.data.txId, {
        ...bodyParsed.data,
        idempotencyKey,
      });

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const voidStampHandler = createVoidStampHandler();

export function createListTransactionsHandler(service: StampsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = listTransactionsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Validation failed', parsed.error.flatten());
      }

      const tenant = requireTenantContext();
      const result = await service.listTransactions(tenant, parsed.data);

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export const listTransactionsHandler = createListTransactionsHandler();
