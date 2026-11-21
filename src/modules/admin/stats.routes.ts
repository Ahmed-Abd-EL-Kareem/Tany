import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import { adminGetPlatformStatsHandler } from './controller.js';

export const adminStatsRouter = Router();

// Platform Superadmin Global KPI Overview
adminStatsRouter.get(
  '/admin/stats/overview',
  requireAuth(),
  requireSuperadmin,
  adminGetPlatformStatsHandler,
);
