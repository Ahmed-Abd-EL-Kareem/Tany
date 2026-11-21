import { Router } from 'express';
import { adminPlansRouter } from './plans.routes.js';
import { adminSubscriptionsRouter } from './subscriptions.routes.js';
import { adminBusinessesRouter } from './businesses.routes.js';

export const adminRouter = Router();

adminRouter.use(adminPlansRouter);
adminRouter.use(adminSubscriptionsRouter);
adminRouter.use(adminBusinessesRouter);

export * from './plans.routes.js';
export * from './subscriptions.routes.js';
export * from './businesses.routes.js';
