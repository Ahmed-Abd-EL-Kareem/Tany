import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  planListResponseSchema,
  planResponseSchema,
  createPlanBodySchema,
  updatePlanBodySchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'FORBIDDEN' }),
    message: z.string().openapi({ example: 'Superadmin access required' }),
    details: z.unknown().optional(),
  }),
});

const planIdParamSchema = z.object({
  id: z.string().openapi({ example: 'plan_01hy4abc123', description: 'Plan ID' }),
});

const adminPlansQuerySchema = z.object({
  isActive: z.enum(['true', 'false']).optional().openapi({
    example: 'true',
    description: 'Filter plans by active status',
  }),
});

// Merchant Owner - Available Plans
registerRoute({
  method: 'get',
  path: '/api/v1/plans',
  summary: 'List Available Plans',
  description: 'Retrieves all active subscription plans available for merchants.',
  tags: ['Subscriptions'],
  responses: {
    200: {
      description: 'List of active plans',
      content: {
        'application/json': {
          schema: planListResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners may view subscription plans',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - List Plans
registerRoute({
  method: 'get',
  path: '/api/v1/admin/plans',
  summary: 'Admin: List All Plans',
  description: 'Retrieves all subscription plans (including inactive ones) with optional filters.',
  tags: ['Admin'],
  request: {
    query: adminPlansQuerySchema,
  },
  responses: {
    200: {
      description: 'List of plans',
      content: {
        'application/json': {
          schema: planListResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Create Plan
registerRoute({
  method: 'post',
  path: '/api/v1/admin/plans',
  summary: 'Admin: Create Plan',
  description: 'Creates a new subscription plan with specific limits and features.',
  tags: ['Admin'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: createPlanBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Plan created successfully',
      content: {
        'application/json': {
          schema: planResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Conflict: plan with this slug already exists',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Get Plan by ID
registerRoute({
  method: 'get',
  path: '/api/v1/admin/plans/{id}',
  summary: 'Admin: Get Plan by ID',
  description: 'Retrieves a single subscription plan by ID.',
  tags: ['Admin'],
  request: {
    params: planIdParamSchema,
  },
  responses: {
    200: {
      description: 'Plan details',
      content: {
        'application/json': {
          schema: planResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Plan not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Update Plan
registerRoute({
  method: 'patch',
  path: '/api/v1/admin/plans/{id}',
  summary: 'Admin: Update Plan',
  description: 'Updates plan fields, limits, pricing, or status.',
  tags: ['Admin'],
  request: {
    params: planIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updatePlanBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Plan updated successfully',
      content: {
        'application/json': {
          schema: planResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Plan not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Conflict: plan slug already taken',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Delete Plan
registerRoute({
  method: 'delete',
  path: '/api/v1/admin/plans/{id}',
  summary: 'Admin: Delete Plan',
  description: 'Deletes a plan. Blocked if active subscriptions exist for this plan.',
  tags: ['Admin'],
  request: {
    params: planIdParamSchema,
  },
  responses: {
    200: {
      description: 'Plan deleted successfully',
      content: {
        'application/json': {
          schema: z.object({ message: z.string().openapi({ example: 'Plan deleted successfully' }) }),
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Plan not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Conflict: plan cannot be deleted because subscriptions reference it',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
