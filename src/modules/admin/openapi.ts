import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  listAdminBusinessesQuerySchema,
  adminListBusinessesResponseSchema,
  adminBusinessDetailsResponseSchema,
  listAdminAuditLogsQuerySchema,
  adminListAuditLogsResponseSchema,
  platformStatsOverviewResponseSchema,
  impersonateUserParamSchema,
  impersonateUserBodySchema,
  impersonateUserResponseSchema,
  stopImpersonateResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'FORBIDDEN' }),
    message: z.string().openapi({ example: 'Superadmin access required' }),
    details: z.unknown().optional(),
  }),
});

const businessIdParamSchema = z.object({
  id: z.string().openapi({ example: 'biz_01hy4abc123', description: 'Business ID' }),
});

// Admin - List Businesses
registerRoute({
  method: 'get',
  path: '/api/v1/admin/businesses',
  summary: 'Admin Shop Directory',
  description:
    'List all businesses with optional filtering by status, plan slug, search query, and pagination. Superadmin only.',
  tags: ['Admin', 'Business'],
  request: {
    query: listAdminBusinessesQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated shop directory',
      content: {
        'application/json': {
          schema: adminListBusinessesResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Get Business Details
registerRoute({
  method: 'get',
  path: '/api/v1/admin/businesses/{id}',
  summary: 'Admin Shop Details',
  description:
    'Comprehensive 360-degree view of a business including branch, staff, program, customer, and subscription metrics. Superadmin only.',
  tags: ['Admin', 'Business'],
  request: {
    params: businessIdParamSchema,
  },
  responses: {
    200: {
      description: 'Business details and metric counters',
      content: {
        'application/json': {
          schema: adminBusinessDetailsResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Business not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - List Business-specific Audit Logs
registerRoute({
  method: 'get',
  path: '/api/v1/admin/businesses/{id}/audit-logs',
  summary: 'Admin Business Audit Logs',
  description:
    'Retrieve paginated audit logs scoped to a specific business. Superadmin only.',
  tags: ['Admin', 'Audit'],
  request: {
    params: businessIdParamSchema,
    query: listAdminAuditLogsQuerySchema.omit({ businessId: true }),
  },
  responses: {
    200: {
      description: 'Paginated business audit logs',
      content: {
        'application/json': {
          schema: adminListAuditLogsResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - List Global Audit Logs
registerRoute({
  method: 'get',
  path: '/api/v1/admin/audit-logs',
  summary: 'Admin Global Audit Logs',
  description:
    'Retrieve paginated platform audit logs with optional filtering by businessId, action, and actorId. Superadmin only.',
  tags: ['Admin', 'Audit'],
  request: {
    query: listAdminAuditLogsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated platform audit logs',
      content: {
        'application/json': {
          schema: adminListAuditLogsResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Platform KPI Overview Stats
registerRoute({
  method: 'get',
  path: '/api/v1/admin/stats/overview',
  summary: 'Admin Platform KPI Overview',
  description:
    'Aggregate platform KPI metrics including business status counts, subscription breakdown, MRR calculation, and loyalty totals. Superadmin only.',
  tags: ['Admin', 'Stats'],
  responses: {
    200: {
      description: 'Platform KPI overview statistics',
      content: {
        'application/json': {
          schema: platformStatsOverviewResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Superadmin access required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Impersonate User
registerRoute({
  method: 'post',
  path: '/api/v1/admin/impersonate/{userId}',
  summary: 'Superadmin Impersonate User',
  description:
    'Creates a time-limited support session impersonating a shop user. Mandatory audit log is written. Superadmin only.',
  tags: ['Admin', 'Impersonation'],
  request: {
    params: impersonateUserParamSchema,
    body: {
      content: {
        'application/json': {
          schema: impersonateUserBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Impersonation session established',
      content: {
        'application/json': {
          schema: impersonateUserResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid input or self-impersonation attempt',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: superadmin access required or cannot impersonate superadmin/banned user',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'User not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

// Admin - Stop Impersonating
registerRoute({
  method: 'post',
  path: '/api/v1/admin/impersonate/stop',
  summary: 'Stop Active Impersonation',
  description:
    'Terminates the active impersonated session and logs termination audit event.',
  tags: ['Admin', 'Impersonation'],
  responses: {
    200: {
      description: 'Impersonation session terminated',
      content: {
        'application/json': {
          schema: stopImpersonateResponseSchema,
        },
      },
    },
    400: {
      description: 'Not currently an active impersonation session',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
