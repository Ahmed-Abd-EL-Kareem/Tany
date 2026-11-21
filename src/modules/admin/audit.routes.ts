import { Router } from 'express';
import { requireAuth, requireSuperadmin } from '@/middleware/auth.js';
import { adminListAuditLogsHandler } from './controller.js';

export const adminAuditRouter = Router();

// Platform Superadmin Global Audit Log Viewer
adminAuditRouter.get(
  '/admin/audit-logs',
  requireAuth(),
  requireSuperadmin,
  adminListAuditLogsHandler,
);
