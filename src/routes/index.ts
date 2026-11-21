import { Router } from 'express';
import { healthRouter } from '@/routes/health.js';
import { authRouter } from '@/modules/auth/index.js';
import { businessRouter } from '@/modules/business/index.js';
import { branchesRouter } from '@/modules/branches/index.js';
import { staffRouter } from '@/modules/staff/index.js';
import { brandRouter } from '@/modules/brand/index.js';
import { programsRouter } from '@/modules/programs/index.js';
import { publicRouter } from '@/modules/public/index.js';
import { customersRouter } from '@/modules/customers/index.js';
import { cardsRouter } from '@/modules/cards/index.js';
import { stampsRouter } from '@/modules/stamps/index.js';
import { walletRouter } from '@/modules/wallet/index.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use(authRouter);
apiRouter.use(businessRouter);
apiRouter.use(branchesRouter);
apiRouter.use(staffRouter);
apiRouter.use(brandRouter);
apiRouter.use(programsRouter);
apiRouter.use(publicRouter);
apiRouter.use(customersRouter);
apiRouter.use(cardsRouter);
apiRouter.use(stampsRouter);
apiRouter.use(walletRouter);
