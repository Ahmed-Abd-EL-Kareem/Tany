import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { impersonateUserBodySchema } from './schemas.js';
import {
  adminImpersonateUserHandler,
  adminStopImpersonatingHandler,
} from './impersonation.controller.js';

export const adminImpersonationRouter = Router();

// Stop Active Impersonation Session (must precede :userId parameter)
adminImpersonationRouter.post(
  '/admin/impersonate/stop',
  requireAuth(),
  adminStopImpersonatingHandler,
);

// Platform Superadmin Support Impersonation
adminImpersonationRouter.post(
  '/admin/impersonate/:userId',
  requireAuth(),
  requireSuperadmin,
  validateBody(impersonateUserBodySchema),
  adminImpersonateUserHandler,
);
