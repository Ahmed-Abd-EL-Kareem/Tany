import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { createStaffSchema, updateStaffSchema, resetStaffPasswordSchema } from './schemas.js';
import {
  listStaffHandler,
  getStaffHandler,
  createStaffHandler,
  updateStaffHandler,
  deactivateStaffHandler,
  resetStaffPasswordHandler,
} from './controller.js';

export const staffRouter = Router();

staffRouter.get(
  '/staff',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listStaffHandler,
);

staffRouter.post(
  '/staff',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(createStaffSchema),
  createStaffHandler,
);

staffRouter.get(
  '/staff/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getStaffHandler,
);

staffRouter.patch(
  '/staff/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(updateStaffSchema),
  updateStaffHandler,
);

staffRouter.delete(
  '/staff/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  deactivateStaffHandler,
);

staffRouter.post(
  '/staff/:id/reset-password',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(resetStaffPasswordSchema),
  resetStaffPasswordHandler,
);
