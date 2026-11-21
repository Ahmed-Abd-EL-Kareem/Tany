import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { requireFeature } from '@/modules/subscriptions/index.js';
import { validateBody } from '@/middleware/validate.js';
import { updateCustomerBodySchema } from './schemas.js';
import {
  listCustomersHandler,
  getCustomerHandler,
  updateCustomerHandler,
  exportCustomersHandler,
} from './controller.js';

export const customersRouter = Router();

// List & search customers (owner/manager)
customersRouter.get(
  '/customers',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listCustomersHandler,
);

// Export CSV strictly owner only (must be mounted BEFORE /customers/:id to prevent shadowing)
customersRouter.get(
  '/customers/export',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  requireFeature('export'),
  exportCustomersHandler,
);

// Customer details by ID (owner/manager)
customersRouter.get(
  '/customers/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getCustomerHandler,
);

// Update customer details / internal notes (owner/manager)
customersRouter.patch(
  '/customers/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(updateCustomerBodySchema),
  updateCustomerHandler,
);
