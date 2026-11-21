import { Router } from 'express';
import { getGoogleWalletSaveLinkHandler, googleCallbackHandler } from './controller.js';

export const walletRouter = Router();

walletRouter.get('/public/cards/:publicId/google-wallet', getGoogleWalletSaveLinkHandler);
walletRouter.post('/google/callback', googleCallbackHandler);

