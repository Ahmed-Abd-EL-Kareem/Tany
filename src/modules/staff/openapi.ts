import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  staffResponseSchema,
  listStaffResponseSchema,
  createStaffSchema,
  updateStaffSchema,
  resetStaffPasswordSchema,
  staffIdParamSchema,
  listStaffQuerySchema,
  resetPasswordResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'FORBIDDEN' }),
    message: z.string().openapi({ example: 'Managers can only manage employees' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/staff',
  summary: 'List Staff',
  description:
    'Retrieves paginated list of staff members for active tenant. Managers only see staff in their assigned branches.',
  tags: ['Staff'],
  request: {
    query: listStaffQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of staff',
      content: { 'application/json': { schema: listStaffResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may list staff',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/staff',
  summary: 'Create / Invite Staff',
  description:
    'Creates a manager or employee with assigned branches and daily stamp limit. Managers may only create employees within their branch scope.',
  tags: ['Staff'],
  request: {
    body: {
      content: { 'application/json': { schema: createStaffSchema } },
    },
  },
  responses: {
    201: {
      description: 'Staff member created successfully',
      content: { 'application/json': { schema: staffResponseSchema } },
    },
    400: {
      description: 'Validation failed or missing required fields',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description:
        'Forbidden: role hierarchy/branch scope violation or subscription plan limit exceeded (PLAN_LIMIT_EXCEEDED)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'User already exists as staff in this business',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/staff/{id}',
  summary: 'Get Staff Details',
  description:
    'Retrieves details for a specific staff member. Managers only have access to staff within their branch scope.',
  tags: ['Staff'],
  request: {
    params: staffIdParamSchema,
  },
  responses: {
    200: {
      description: 'Staff details',
      content: { 'application/json': { schema: staffResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: staff member outside assigned branch scope',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Staff member not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/staff/{id}',
  summary: 'Update Staff',
  description:
    'Updates staff role, assigned branches, daily stamp limit, or active status. Deactivating staff immediately terminates their session.',
  tags: ['Staff'],
  request: {
    params: staffIdParamSchema,
    body: {
      content: { 'application/json': { schema: updateStaffSchema } },
    },
  },
  responses: {
    200: {
      description: 'Updated staff details',
      content: { 'application/json': { schema: staffResponseSchema } },
    },
    400: {
      description: 'Validation failed, empty body, or owner deactivating self',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description:
        'Forbidden: role hierarchy/branch scope violation or subscription plan limit exceeded (PLAN_LIMIT_EXCEEDED)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Staff member not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'delete',
  path: '/api/v1/staff/{id}',
  summary: 'Deactivate Staff',
  description: 'Deactivates a staff member (sets is_active to false and revokes active sessions).',
  tags: ['Staff'],
  request: {
    params: staffIdParamSchema,
  },
  responses: {
    200: {
      description: 'Deactivated staff details',
      content: { 'application/json': { schema: staffResponseSchema } },
    },
    400: {
      description: 'Cannot deactivate the shop owner',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: access denied',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Staff member not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/staff/{id}/reset-password',
  summary: 'Reset Staff Password',
  description: 'Resets the password for a staff member and revokes their active sessions.',
  tags: ['Staff'],
  request: {
    params: staffIdParamSchema,
    body: {
      content: { 'application/json': { schema: resetStaffPasswordSchema } },
    },
  },
  responses: {
    200: {
      description: 'Password reset successfully',
      content: { 'application/json': { schema: resetPasswordResponseSchema } },
    },
    400: {
      description: 'Invalid password format (minimum 8 characters)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description:
        'Forbidden: managers cannot reset passwords for other managers/owners, and tenant admins cannot reset credentials of multi-business or superadmin accounts',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Staff member not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
