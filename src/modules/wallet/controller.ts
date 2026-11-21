import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { walletService as defaultWalletService, type WalletService } from './service.js';
import { publicCardParamsSchema } from './schemas.js';
import { BadRequestError } from '@/platform/errors.js';

export function createGetGoogleWalletSaveLinkHandler(
  service: WalletService = defaultWalletService
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = publicCardParamsSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid card ID format', parsed.error.flatten());
      }
      const { publicId } = parsed.data;

      const result = await service.getOrCreateCardSaveLink(publicId);

      if (req.query.redirect === 'true') {
        res.redirect(result.saveUrl);
        return;
      }

      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getGoogleWalletSaveLinkHandler = createGetGoogleWalletSaveLinkHandler();
