import { Router } from 'express';
import { adminPlansRouter } from './plans.routes.js';
import { adminSubscriptionsRouter } from './subscriptions.routes.js';
import { adminBusinessesRouter } from './businesses.routes.js';
import { adminAuditRouter } from './audit.routes.js';
import { adminStatsRouter } from './stats.routes.js';
import { adminImpersonationRouter } from './impersonation.routes.js';
import './openapi.js';

export const adminRouter = Router();

adminRouter.use(adminPlansRouter);
adminRouter.use(adminSubscriptionsRouter);
adminRouter.use(adminBusinessesRouter);
adminRouter.use(adminAuditRouter);
adminRouter.use(adminStatsRouter);
adminRouter.use(adminImpersonationRouter);

export * from './plans.routes.js';
export * from './subscriptions.routes.js';
export * from './businesses.routes.js';
export * from './audit.routes.js';
export * from './stats.routes.js';
export * from './impersonation.routes.js';
export * from './types.js';
export * from './schemas.js';
export * from './repository.js';
export * from './service.js';
export * from './controller.js';
export * from './impersonation.service.js';
export * from './impersonation.controller.js';
