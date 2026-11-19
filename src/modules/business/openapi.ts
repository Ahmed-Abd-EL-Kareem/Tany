import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  getBusinessResponseSchema,
  updateBusinessSchema,
  updateBusinessResponseSchema,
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
