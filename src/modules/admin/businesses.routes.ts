import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import {
  adminSuspendBusinessHandler,
  adminReactivateBusinessHandler,
  suspendBusinessBodySchema,
} from '@/modules/business/index.js';

export const adminBusinessesRouter = Router();

// Platform Superadmin Business Suspension
adminBusinessesRouter.post(
  '/admin/businesses/:id/suspend',
  requireAuth(),
  requireSuperadmin,
  validateBody(suspendBusinessBodySchema),
  adminSuspendBusinessHandler,
);

// Platform Superadmin Business Reactivation
adminBusinessesRouter.post(
  '/admin/businesses/:id/reactivate',
  requireAuth(),
  requireSuperadmin,
  adminReactivateBusinessHandler,
);
