import { Router } from 'express';
import { healthRouter } from '@/routes/health.js';
import { authRouter } from '@/modules/auth/index.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use(authRouter);

