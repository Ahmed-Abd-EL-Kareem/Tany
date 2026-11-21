import { Router } from 'express';
import { adminPlansRouter } from './plans.routes.js';

export const adminRouter = Router();

adminRouter.use(adminPlansRouter);

export * from './plans.routes.js';
