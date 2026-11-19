import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { createProgramSchema, updateProgramSchema } from './schemas.js';
import {
  listProgramsHandler,
  getProgramHandler,
  createProgramHandler,
  updateProgramHandler,
  publishProgramHandler,
  archiveProgramHandler,
  getProgramQrHandler,
} from './controller.js';

export const programsRouter = Router();

programsRouter.get(
  '/programs',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listProgramsHandler,
);

programsRouter.post(
  '/programs',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(createProgramSchema),
  createProgramHandler,
);

programsRouter.get(
  '/programs/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getProgramHandler,
);

programsRouter.get(
  '/programs/:id/qr',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getProgramQrHandler,
);

programsRouter.patch(
  '/programs/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(updateProgramSchema),
  updateProgramHandler,
);

programsRouter.post(
  '/programs/:id/publish',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  publishProgramHandler,
);

programsRouter.post(
  '/programs/:id/archive',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  archiveProgramHandler,
);
