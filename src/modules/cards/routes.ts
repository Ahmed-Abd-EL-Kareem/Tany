import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { createRateLimiter, type RateLimitOptions } from '@/middleware/rate-limit.js';
import { cardsLookupHandler } from './controller.js';

export function createCardsLookupRateLimiter(options: RateLimitOptions = {}) {
  return createRateLimiter({
    keyPrefix: 'cards_lookup',
    windowMs: options.windowMs ?? 60 * 1000,
    maxRequests: options.maxRequests ?? 60,
    keyGenerator: (req) => `${req.user?.id ?? req.ip}`,
    message: 'Too many card lookup requests. Please slow down.',
    failClosed: options.failClosed ?? true,
    ...options,
  });
}

export const cardsLookupRateLimiter = createCardsLookupRateLimiter();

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
