import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { createRateLimiter } from '@/middleware/rate-limit.js';
import { cardsLookupHandler } from './controller.js';

export const cardsLookupRateLimiter = createRateLimiter({
  keyPrefix: 'cards_lookup',
  windowMs: 60 * 1000,
  maxRequests: 60,
  keyGenerator: (req) => `${req.user?.id ?? req.ip}`,
  message: 'Too many card lookup requests. Please slow down.',
});

export const cardsRouter = Router();

// Card lookup for POS screen (employee, manager, owner)
cardsRouter.get(
  '/cards/lookup',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner', 'manager', 'employee'),
  cardsLookupRateLimiter,
  cardsLookupHandler,
);
