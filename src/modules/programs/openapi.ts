import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  programResponseSchema,
  listProgramsResponseSchema,
  createProgramSchema,
  updateProgramSchema,
  programIdParamSchema,
  listProgramsQuerySchema,
  programQrQuerySchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Program not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/programs',
  summary: 'List Programs',
  description:
    'Retrieves paginated list of loyalty programs for the active tenant, with optional status filter.',
  tags: ['Programs'],
  request: {
    query: listProgramsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of programs',
      content: {
        'application/json': {
          schema: listProgramsResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers may list programs',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/programs',
  summary: 'Create Program',
  description:
    'Creates a new loyalty program in draft status for the active shop. Validates globally unique slug and invokes plan limit hooks.',
  tags: ['Programs'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: createProgramSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Program created successfully in draft status',
      content: {
        'application/json': {
          schema: programResponseSchema,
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
      description: 'Conflict: program with this slug already exists',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/programs/{id}',
  summary: 'Get Program Details',
  description: 'Retrieves details for a specific loyalty program owned by the active shop.',
  tags: ['Programs'],
  request: {
    params: programIdParamSchema,
  },
  responses: {
    200: {
      description: 'Program details',
      content: {
        'application/json': {
          schema: programResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers can view programs',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found or belongs to another business',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/programs/{id}',
  summary: 'Update Program',
  description:
    'Updates program metadata, reward text, or design tokens. Once published, stampsRequired and slug cannot be altered.',
  tags: ['Programs'],
  request: {
    params: programIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updateProgramSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Program updated successfully',
      content: {
        'application/json': {
          schema: programResponseSchema,
        },
      },
    },
    400: {
      description: 'Bad Request: invalid lifecycle update or attempting to alter published rules',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers can update programs',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found or belongs to another business',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    409: {
      description: 'Conflict: program slug collision',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/programs/{id}/publish',
  summary: 'Publish Program',
  description:
    'Transitions a draft program to published status so customers can join and receive loyalty cards.',
  tags: ['Programs'],
  request: {
    params: programIdParamSchema,
  },
  responses: {
    200: {
      description: 'Program published successfully',
      content: {
        'application/json': {
          schema: programResponseSchema,
        },
      },
    },
    400: {
      description: 'Bad Request: program is already published or has been archived',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/programs/{id}/archive',
  summary: 'Archive Program',
  description:
    'Retires an active or draft loyalty program, preventing new joins and customer enrollments.',
  tags: ['Programs'],
  request: {
    params: programIdParamSchema,
  },
  responses: {
    200: {
      description: 'Program archived successfully',
      content: {
        'application/json': {
          schema: programResponseSchema,
        },
      },
    },
    400: {
      description: 'Bad Request: program is already archived',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/programs/{id}/qr',
  summary: 'Generate Program Join QR Code',
  description:
    'Generates a high-resolution QR code in PNG or SVG format pointing to the public enrollment URL for the program.',
  tags: ['Programs'],
  request: {
    params: programIdParamSchema,
    query: programQrQuerySchema,
  },
  responses: {
    200: {
      description: 'QR Code Image (PNG buffer or SVG markup)',
      content: {
        'image/png': {
          schema: z.string().openapi({ format: 'binary' }),
        },
        'image/svg+xml': {
          schema: z.string().openapi({ example: '<svg>...</svg>' }),
        },
      },
    },
    400: {
      description: 'Bad Request: invalid query parameters or program is archived',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only owners and managers can generate QR codes',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
