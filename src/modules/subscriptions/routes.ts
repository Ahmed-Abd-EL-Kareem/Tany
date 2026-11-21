import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { getPlansHandler, getCurrentSubscriptionHandler } from './controller.js';

export const subscriptionsRouter = Router();

// Merchant Owner view of available active plans
subscriptionsRouter.get(
  '/plans',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  getPlansHandler,
);

// Merchant Owner view of current subscription & plan limits
subscriptionsRouter.get(
  '/subscription',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  getCurrentSubscriptionHandler,
);
