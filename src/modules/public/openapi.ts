import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  publicJoinParamSchema,
  publicJoinBodySchema,
  publicJoinProgramInfoResponseSchema,
  publicJoinResultResponseSchema,
  publicCardParamSchema,
  publicCardResponseSchema,
  updateConsentBodySchema,
  updateConsentResponseSchema,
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
    429: {
      description: 'Too many join attempts from this IP address or phone number',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/public/cards/{publicId}',
  summary: 'Get Public Browser Fallback Card Details',
  description:
    'Public endpoint returning browser fallback loyalty card details, current stamp progress, reward goal, and shop branding for unauthenticated customers.',
  tags: ['Public'],
  request: {
    params: publicCardParamSchema,
  },
  responses: {
    200: {
      description: 'Card details, program goals, and brand aesthetic',
      content: {
        'application/json': {
          schema: publicCardResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid card public ID format',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Card, program, or customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/public/cards/{publicId}/consent',
  summary: 'Update Customer Marketing Consent (Opt In / Opt Out)',
  description:
    'Public endpoint allowing card holders to update their marketing consent preferences directly using their unguessable card public ID.',
  tags: ['Public'],
  request: {
    params: publicCardParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updateConsentBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Consent updated successfully',
      content: {
        'application/json': {
          schema: updateConsentResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid input or card public ID format',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Card or customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Too many requests from this IP address',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
