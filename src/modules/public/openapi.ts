import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  publicJoinParamSchema,
  publicJoinBodySchema,
  publicJoinProgramInfoResponseSchema,
  publicJoinResultResponseSchema,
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
  path: '/api/v1/public/join/{programSlug}',
  summary: 'Get Public Program Details for Join Page',
  description:
    'Public endpoint returning published program details and shop branding for customer enrollment UI.',
  tags: ['Public'],
  request: {
    params: publicJoinParamSchema,
  },
  responses: {
    200: {
      description: 'Program and brand details',
      content: {
        'application/json': {
          schema: publicJoinProgramInfoResponseSchema,
        },
      },
    },
    400: {
      description: 'Program is not published or archived',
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
  path: '/api/v1/public/join/{programSlug}',
  summary: 'Customer Self-Enrollment (Public Join)',
  description:
    'Enrolls a customer by phone number into the published loyalty program, deduplicating records per business and issuing/retrieving their card.',
  tags: ['Public'],
  request: {
    params: publicJoinParamSchema,
    body: {
      content: {
        'application/json': {
          schema: publicJoinBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Customer enrolled and card issued or retrieved',
      content: {
        'application/json': {
          schema: publicJoinResultResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid Egyptian mobile number, bot submission, or program not published',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
