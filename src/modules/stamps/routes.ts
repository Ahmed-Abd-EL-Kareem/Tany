import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { stampsHandler, redemptionsHandler } from './controller.js';

export const stampsRouter = Router();

// Add stamp(s) to a customer card (employee, manager, owner)
stampsRouter.post(
  '/stamps',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  stampsHandler,
);

// Redeem available reward(s) from a customer card (employee, manager, owner)
stampsRouter.post(
  '/redemptions',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  redemptionsHandler,
);
