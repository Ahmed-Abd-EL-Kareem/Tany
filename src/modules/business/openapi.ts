import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  getBusinessResponseSchema,
  updateBusinessSchema,
  updateBusinessResponseSchema,
  suspendBusinessBodySchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'FORBIDDEN' }),
    message: z.string().openapi({ example: 'Access denied. Requires one of roles: [owner]' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/business',
  summary: 'Get Business Profile',
  description:
    'Retrieves the shop profile for the active tenant. Accessible to all shop members (owner, manager, employee, superadmin).',
  tags: ['Business'],
  responses: {
    200: {
      description: 'Active business profile details',
      content: {
        'application/json': {
          schema: getBusinessResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required or session expired',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    403: {
      description: 'Forbidden: not authorized to access this tenant',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    404: {
      description: 'Business not found for active tenant',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/business',
  summary: 'Update Business Profile',
  description:
    'Updates shop profile information (name, contact email, contact phone, locale). Restricted to shop owners. Slug and ID are strictly immutable.',
  tags: ['Business'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: updateBusinessSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated business profile details',
      content: {
        'application/json': {
          schema: updateBusinessResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed or attempt to modify immutable fields (e.g. slug)',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required or session expired',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    403: {
      description: 'Forbidden: only shop owner can modify business profile',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    404: {
      description: 'Business not found for active tenant',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/admin/businesses/{id}/suspend',
  summary: 'Suspend Business',
  description:
    'Suspends an active business, revokes all user sessions, and blocks public joins and transactions. Superadmin only.',
  tags: ['Admin', 'Business'],
  request: {
    params: z.object({
      id: z.string().openapi({ description: 'Business ID to suspend', example: 'biz_01hy4abc123' }),
    }),
    body: {
      content: {
        'application/json': {
          schema: suspendBusinessBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Business successfully suspended',
      content: {
        'application/json': {
          schema: getBusinessResponseSchema,
        },
      },
    },
    400: {
      description: 'Business is already suspended or invalid input',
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
      description: 'Business not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/admin/businesses/{id}/reactivate',
  summary: 'Reactivate Business',
  description:
    'Reactivates a suspended business, allowing user logins, public joins, and transactions. Superadmin only.',
  tags: ['Admin', 'Business'],
  request: {
    params: z.object({
      id: z
        .string()
        .openapi({ description: 'Business ID to reactivate', example: 'biz_01hy4abc123' }),
    }),
  },
  responses: {
    200: {
      description: 'Business successfully reactivated',
      content: {
        'application/json': {
          schema: getBusinessResponseSchema,
        },
      },
    },
    400: {
      description: 'Business is already active',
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
      description: 'Business not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
