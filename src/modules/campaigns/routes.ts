import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import {
  createCampaignSchema,
  updateCampaignSchema,
  scheduleCampaignSchema,
} from './schemas.js';
import {
  listCampaignsHandler,
  getCampaignHandler,
  createCampaignHandler,
  updateCampaignHandler,
  deleteCampaignHandler,
  scheduleCampaignHandler,
  cancelCampaignHandler,
  previewCampaignHandler,
  sendCampaignHandler,
  listCampaignSendsHandler,
} from './controller.js';

export const campaignsRouter = Router();

campaignsRouter.get(
  '/campaigns',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listCampaignsHandler,
);

campaignsRouter.post(
  '/campaigns',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(createCampaignSchema),
  createCampaignHandler,
);

campaignsRouter.get(
  '/campaigns/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  getCampaignHandler,
);

campaignsRouter.patch(
  '/campaigns/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(updateCampaignSchema),
  updateCampaignHandler,
);

campaignsRouter.delete(
  '/campaigns/:id',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  deleteCampaignHandler,
);

campaignsRouter.post(
  '/campaigns/:id/schedule',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  validateBody(scheduleCampaignSchema),
  scheduleCampaignHandler,
);

campaignsRouter.post(
  '/campaigns/:id/cancel',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  cancelCampaignHandler,
);

campaignsRouter.get(
  '/campaigns/:id/preview',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  previewCampaignHandler,
);

campaignsRouter.post(
  '/campaigns/:id/send',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  sendCampaignHandler,
);

campaignsRouter.get(
  '/campaigns/:id/sends',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager'),
  listCampaignSendsHandler,
);
