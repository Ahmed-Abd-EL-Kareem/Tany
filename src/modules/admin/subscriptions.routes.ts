import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import {
  adminActivateSubscriptionHandler,
  adminGetBusinessSubscriptionHandler,
  adminCancelSubscriptionHandler,
} from '@/modules/subscriptions/controller.js';

export const adminSubscriptionsRouter = Router();

// Platform Superadmin Manual Billing & Subscription Management
adminSubscriptionsRouter.post(
  '/admin/businesses/:id/subscription',
  requireAuth(),
  requireSuperadmin,
  adminActivateSubscriptionHandler,
);

adminSubscriptionsRouter.get(
  '/admin/businesses/:id/subscription',
  requireAuth(),
  requireSuperadmin,
  adminGetBusinessSubscriptionHandler,
);

adminSubscriptionsRouter.post(
  '/admin/businesses/:id/subscription/cancel',
  requireAuth(),
  requireSuperadmin,
  adminCancelSubscriptionHandler,
);
