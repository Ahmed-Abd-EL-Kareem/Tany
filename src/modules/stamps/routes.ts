import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { stampsHandler } from './controller.js';

export const stampsRouter = Router();

// Add stamp(s) to a customer card (employee, manager, owner)
stampsRouter.post(
  '/stamps',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  stampsHandler,
);
