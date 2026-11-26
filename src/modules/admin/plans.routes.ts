import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import {
  adminListPlansHandler,
  adminGetPlanHandler,
  adminCreatePlanHandler,
  adminUpdatePlanHandler,
  adminDeletePlanHandler,
} from '@/modules/subscriptions/controller.js';

export const adminPlansRouter = Router();

// Platform Superadmin CRUD for Plans
adminPlansRouter.get('/admin/plans', requireAuth(), requireSuperadmin, adminListPlansHandler);
adminPlansRouter.post('/admin/plans', requireAuth(), requireSuperadmin, adminCreatePlanHandler);
adminPlansRouter.get('/admin/plans/:id', requireAuth(), requireSuperadmin, adminGetPlanHandler);
adminPlansRouter.patch(
  '/admin/plans/:id',
  requireAuth(),
  requireSuperadmin,
  adminUpdatePlanHandler,
);
adminPlansRouter.delete(
  '/admin/plans/:id',
  requireAuth(),
  requireSuperadmin,
  adminDeletePlanHandler,
);
