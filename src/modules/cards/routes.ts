import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { cardsLookupHandler } from './controller.js';

export const cardsRouter = Router();

// Card lookup for POS screen (employee, manager, owner)
cardsRouter.get(
  '/cards/lookup',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  cardsLookupHandler,
);
