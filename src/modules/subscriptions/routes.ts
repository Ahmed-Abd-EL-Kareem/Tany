import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { getPlansHandler } from './controller.js';

export const subscriptionsRouter = Router();

// Merchant Owner view of available active plans
subscriptionsRouter.get(
  '/plans',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  getPlansHandler,
);
