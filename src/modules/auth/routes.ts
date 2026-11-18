import { Router } from 'express';
import { validateBody } from '@/middleware/validate.js';
import { requireAuth, resolveTenantContext } from '@/middleware/auth.js';
import { registerBusinessSchema } from './schemas.js';
import { registerBusinessHandler, getMeHandler } from './controller.js';

export const authRouter = Router();

authRouter.post(
  '/auth/register-business',
  validateBody(registerBusinessSchema),
  registerBusinessHandler,
);

authRouter.get(
  '/me',
  requireAuth(),
  resolveTenantContext(),
  getMeHandler,
);

