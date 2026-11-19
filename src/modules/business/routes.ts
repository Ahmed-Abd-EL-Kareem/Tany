import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { updateBusinessSchema } from './schemas.js';
import { getBusinessHandler, updateBusinessHandler } from './controller.js';

export const businessRouter = Router();

businessRouter.get('/business', requireAuth(), resolveTenantContext(), getBusinessHandler);

businessRouter.patch(
  '/business',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  validateBody(updateBusinessSchema),
  updateBusinessHandler,
);
