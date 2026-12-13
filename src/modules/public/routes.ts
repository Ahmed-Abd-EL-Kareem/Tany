import { Router } from 'express';
import { validateBody } from '@/middleware/validate.js';
import {
  publicJoinBodySchema,
  updateConsentBodySchema,
  requestOtpBodySchema,
  verifyOtpBodySchema,
} from './schemas.js';
import {
  getPublicJoinProgramHandler,
  publicJoinHandler,
  getPublicCardHandler,
  updatePublicCardConsentHandler,
  requestPublicOtpHandler,
  verifyPublicOtpHandler,
} from './controller.js';
import {
  joinIpRateLimiter,
  joinPhoneRateLimiter,
  otpVerifyPhoneRateLimiter,
  publicCardRateLimiter,
} from './rate-limit.js';

export const publicRouter = Router();

publicRouter.post(
  '/public/otp/send',
  joinIpRateLimiter,
  validateBody(requestOtpBodySchema),
  joinPhoneRateLimiter,
  requestPublicOtpHandler,
);

publicRouter.post(
  '/public/otp/verify',
  joinIpRateLimiter,
  validateBody(verifyOtpBodySchema),
  otpVerifyPhoneRateLimiter,
  verifyPublicOtpHandler,
);

publicRouter.get('/public/join/:programSlug', getPublicJoinProgramHandler);
publicRouter.post(
  '/public/join/:programSlug',
  joinIpRateLimiter,
  validateBody(publicJoinBodySchema),
  joinPhoneRateLimiter,
  publicJoinHandler,
);
publicRouter.get('/public/cards/:publicId', publicCardRateLimiter, getPublicCardHandler);
publicRouter.patch(
  '/public/cards/:publicId/consent',
  joinIpRateLimiter,
  validateBody(updateConsentBodySchema),
  updatePublicCardConsentHandler,
);
