import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import {
  stampsHandler,
  redemptionsHandler,
  voidStampHandler,
  listTransactionsHandler,
} from './controller.js';

export const stampsRouter = Router();

// List transactions (manager, owner only)
stampsRouter.get(
  '/transactions',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listTransactionsHandler,
);

// Add stamp(s) to a customer card (employee, manager, owner)
stampsRouter.post(
  '/stamps',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  stampsHandler,
);

// Void a stamp transaction (manager, owner only)
stampsRouter.post(
  '/stamps/:txId/void',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  voidStampHandler,
);

// Redeem available reward(s) from a customer card (employee, manager, owner)
stampsRouter.post(
  '/redemptions',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  redemptionsHandler,
);
