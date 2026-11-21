import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { getOverviewHandler } from './controller.js';

export const analyticsRouter = Router();

// Overview KPIs (owner, manager)
analyticsRouter.get(
  '/analytics/overview',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getOverviewHandler,
);
