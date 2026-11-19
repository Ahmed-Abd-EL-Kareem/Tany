import { Router } from 'express';
import { validateBody } from '@/middleware/validate.js';
import { publicJoinBodySchema } from './schemas.js';
import {
  getPublicJoinProgramHandler,
  publicJoinHandler,
  getPublicCardHandler,
} from './controller.js';
import { joinIpRateLimiter, joinPhoneRateLimiter } from './rate-limit.js';

export const publicRouter = Router();

publicRouter.get('/public/join/:programSlug', getPublicJoinProgramHandler);
publicRouter.post(
  '/public/join/:programSlug',
  joinIpRateLimiter,
  validateBody(publicJoinBodySchema),
  joinPhoneRateLimiter,
  publicJoinHandler,
);
publicRouter.get('/public/cards/:publicId', getPublicCardHandler);
