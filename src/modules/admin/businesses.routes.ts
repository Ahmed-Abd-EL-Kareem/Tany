import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import {
  adminSuspendBusinessHandler,
  adminReactivateBusinessHandler,
  suspendBusinessBodySchema,
} from '@/modules/business/index.js';
import {
  adminListBusinessesHandler,
  adminGetBusinessDetailsHandler,
  adminGetBusinessAuditLogsHandler,
} from './controller.js';

export const adminBusinessesRouter = Router();

// Platform Superadmin Shop Directory
adminBusinessesRouter.get(
  '/admin/businesses',
  requireAuth(),
  requireSuperadmin,
  adminListBusinessesHandler,
);

// Platform Superadmin Shop Details
adminBusinessesRouter.get(
  '/admin/businesses/:id',
  requireAuth(),
  requireSuperadmin,
  adminGetBusinessDetailsHandler,
);

// Platform Superadmin Shop-specific Audit Logs
adminBusinessesRouter.get(
  '/admin/businesses/:id/audit-logs',
  requireAuth(),
  requireSuperadmin,
  adminGetBusinessAuditLogsHandler,
);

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
