import { Router } from 'express';
import { requireAuth, resolveTenantContext, requireRole } from '@/middleware/auth.js';
import { validateBody } from '@/middleware/validate.js';
import { createRateLimiter } from '@/middleware/rate-limit.js';
import {
  publicDataRequestBodySchema,
  handlePrivacyRequestBodySchema,
} from './schemas.js';
import {
  publicDataRequestHandler,
  listPrivacyRequestsHandler,
  handlePrivacyRequestHandler,
} from './controller.js';

export const publicDataRequestRateLimiter = createRateLimiter({
  keyPrefix: 'public_data_request',
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many data requests from this IP address. Please try again later.',
});

export const complianceRouter = Router();

complianceRouter.post(
  '/public/cards/:publicId/data-request',
  publicDataRequestRateLimiter,
  validateBody(publicDataRequestBodySchema),
  publicDataRequestHandler,
);

complianceRouter.get(
  '/privacy/requests',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  listPrivacyRequestsHandler,
);

complianceRouter.post(
  '/privacy/requests',
  requireAuth(),
  resolveTenantContext(),
  requireRole('owner'),
  validateBody(handlePrivacyRequestBodySchema),
  handlePrivacyRequestHandler,
);
