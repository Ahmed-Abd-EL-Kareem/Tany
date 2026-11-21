import { Router } from 'express';
import { getGoogleWalletSaveLinkHandler } from './controller.js';

export const walletRouter = Router();

walletRouter.get('/public/cards/:publicId/google-wallet', getGoogleWalletSaveLinkHandler);
