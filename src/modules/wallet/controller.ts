import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { walletService as defaultWalletService, type WalletService } from './service.js';
import { publicCardParamsSchema } from './schemas.js';
import { googleCallbackBodySchema, verifyCallbackSignature } from './callback.js';
import { BadRequestError, UnauthorizedError } from '@/platform/errors.js';
import { assertSafeGoogleWalletRedirect } from '@/platform/security.js';
import { config as globalConfig } from '@/config/env.js';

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
        res.redirect(assertSafeGoogleWalletRedirect(result.saveUrl));
        return;
      }

      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export function createGoogleCallbackHandler(
  service: WalletService = defaultWalletService,
  callbackSecret?: string
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const signatureHeader =
        (req.headers['x-goog-signature'] as string) ||
        (req.headers['authorization'] as string);

      const secret =
        callbackSecret ??
        globalConfig.GOOGLE_WALLET_CALLBACK_SECRET;

      if (!secret) {
        throw new UnauthorizedError('Google Wallet callback secret is not configured');
      }

      const isValid = verifyCallbackSignature(signatureHeader, req.body, secret);
      if (!isValid) {
        throw new UnauthorizedError('Invalid or missing callback signature');
      }

      const parsed = googleCallbackBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError('Invalid callback payload', parsed.error.flatten());
      }

      const result = await service.handleWalletCallback(parsed.data);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const getGoogleWalletSaveLinkHandler = createGetGoogleWalletSaveLinkHandler();
export const googleCallbackHandler = createGoogleCallbackHandler();
