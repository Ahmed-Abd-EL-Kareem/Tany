import { Router } from 'express';
import { adminPlansRouter } from './plans.routes.js';
import { adminSubscriptionsRouter } from './subscriptions.routes.js';

export const adminRouter = Router();

adminRouter.use(adminPlansRouter);
adminRouter.use(adminSubscriptionsRouter);

export * from './plans.routes.js';
export * from './subscriptions.routes.js';
