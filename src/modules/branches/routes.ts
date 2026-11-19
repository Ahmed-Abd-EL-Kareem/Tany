import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { createBranchSchema, updateBranchSchema } from './schemas.js';
import {
  listBranchesHandler,
  getBranchHandler,
  createBranchHandler,
  updateBranchHandler,
  deactivateBranchHandler,
} from './controller.js';

export const branchesRouter = Router();

branchesRouter.get(
  '/branches',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listBranchesHandler,
);

branchesRouter.post(
  '/branches',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(createBranchSchema),
  createBranchHandler,
);

branchesRouter.get(
  '/branches/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getBranchHandler,
);

branchesRouter.patch(
  '/branches/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(updateBranchSchema),
  updateBranchHandler,
);

branchesRouter.delete(
  '/branches/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  deactivateBranchHandler,
);
