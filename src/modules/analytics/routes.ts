import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import {
  getOverviewHandler,
  getVisitsHandler,
  getInactiveCustomersHandler,
} from './controller.js';

export const analyticsRouter = Router();

// Overview KPIs (owner, manager)
analyticsRouter.get(
  '/analytics/overview',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getOverviewHandler,
);

// Visits over time (owner, manager)
analyticsRouter.get(
  '/analytics/visits',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getVisitsHandler,
);

// Inactive and near-reward customers win-back list (owner, manager)
analyticsRouter.get(
  '/analytics/inactive-customers',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getInactiveCustomersHandler,
);
