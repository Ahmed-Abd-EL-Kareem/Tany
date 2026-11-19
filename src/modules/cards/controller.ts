import { type Request, type Response, type NextFunction } from 'express';
import { BadRequestError } from '@/platform/errors.js';
import { requireTenantContext } from '@/platform/tenant-context.js';
import { cardsService as defaultService, type CardsService } from './service.js';
import { cardsLookupQuerySchema } from './schemas.js';

export function createCardsLookupHandler(service: CardsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = cardsLookupQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new BadRequestError('Invalid query parameters', parsed.error.flatten());
      }

      const tenant = requireTenantContext();
      const result = await service.lookupCard(tenant, parsed.data);

      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const cardsLookupHandler = createCardsLookupHandler();
