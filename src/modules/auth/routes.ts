import { Router } from 'express';
import { validateBody } from '@/middleware/validate.js';
import { registerBusinessSchema } from './schemas.js';
import { registerBusinessHandler } from './controller.js';

export const authRouter = Router();

authRouter.post(
  '/auth/register-business',
  validateBody(registerBusinessSchema),
  registerBusinessHandler,
);
