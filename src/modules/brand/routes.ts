import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { updateBrandSchema } from './schemas.js';
import {
  getBrandHandler,
  updateBrandHandler,
  uploadBrandAssetHandler,
  handleSingleUpload,
} from './controller.js';

export const brandRouter = Router();

brandRouter.get('/brand', requireAuth(), resolveTenantContext(), getBrandHandler);

brandRouter.put(
  '/brand',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  validateBody(updateBrandSchema),
  updateBrandHandler,
);

brandRouter.post(
  '/brand/logo',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  handleSingleUpload('file'),
  uploadBrandAssetHandler,
);
