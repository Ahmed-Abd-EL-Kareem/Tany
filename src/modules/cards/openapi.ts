import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import { cardsLookupQuerySchema, cardLookupResponseSchema } from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Card not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/cards/lookup',
  summary: 'Card lookup for POS',
  description:
    'Finds a customer card and minimal POS state by scanning a plain card token or entering an Egyptian phone number. Accessible to owner, manager, and employee.',
  tags: ['Cards'],
  request: {
    query: cardsLookupQuerySchema,
  },
  responses: {
    200: {
      description: 'Card lookup details for POS screen',
      content: {
        'application/json': {
          schema: cardLookupResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed (e.g. missing both token and phone, or invalid format)',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    403: {
      description: 'Forbidden - insufficient permissions or unauthorized branch',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    404: {
      description: 'Card or customer not found in active business',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    429: {
      description: 'Too many card lookup requests from this account',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});
