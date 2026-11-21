import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  branchResponseSchema,
  listBranchesResponseSchema,
  createBranchSchema,
  updateBranchSchema,
  branchIdParamSchema,
  listBranchesQuerySchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'FORBIDDEN' }),
    message: z.string().openapi({ example: 'Access denied: branch outside your assigned scope' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/branches',
  summary: 'List Branches',
  description:
    'Retrieves paginated list of branches for the active tenant. Managers only see their assigned branches.',
  tags: ['Branches'],
  request: {
    query: listBranchesQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of branches',
      content: {
        'application/json': {
          schema: listBranchesResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may list branches',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/branches',
  summary: 'Create Branch',
  description:
    'Creates a new branch for the active shop. Invokes plan limits hook and validates unique slug within business.',
  tags: ['Branches'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: createBranchSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Branch created successfully',
      content: {
        'application/json': {
          schema: branchResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed or invalid input format',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description:
        'Forbidden: insufficient role permissions or subscription plan limit exceeded (PLAN_LIMIT_EXCEEDED)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Conflict: branch with this slug already exists in this shop',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/branches/{id}',
  summary: 'Get Branch Details',
  description:
    'Retrieves details for a specific branch. Managers can only view branches in their assigned scope.',
  tags: ['Branches'],
  request: {
    params: branchIdParamSchema,
  },
  responses: {
    200: {
      description: 'Branch details',
      content: {
        'application/json': {
          schema: branchResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: access denied to branch outside assigned scope',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Branch not found or belongs to another business',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/branches/{id}',
  summary: 'Update Branch',
  description:
    'Updates branch information (name, slug, address, phone, isActive). Managers can only update branches in their scope.',
  tags: ['Branches'],
  request: {
    params: branchIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updateBranchSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated branch details',
      content: {
        'application/json': {
          schema: branchResponseSchema,
        },
      },
    },
    400: {
      description:
        'Validation failed, empty update payload, or attempting to deactivate the only active branch',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: access denied to branch outside assigned scope',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Branch not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Conflict: branch with this slug already exists in this shop',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'delete',
  path: '/api/v1/branches/{id}',
  summary: 'Deactivate Branch',
  description:
    'Soft deactivates a branch (sets is_active to false). Deactivating the only active branch is disallowed.',
  tags: ['Branches'],
  request: {
    params: branchIdParamSchema,
  },
  responses: {
    200: {
      description: 'Deactivated branch details',
      content: {
        'application/json': {
          schema: branchResponseSchema,
        },
      },
    },
    400: {
      description: 'Cannot deactivate the only active branch of the business',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: access denied to branch outside assigned scope',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Branch not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
