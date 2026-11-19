import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import { createStampBodySchema, stampResponseSchema } from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'BAD_REQUEST' }),
    message: z.string().openapi({ example: 'Validation failed' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'post',
  path: '/api/v1/stamps',
  summary: 'Issue stamp(s)',
  description:
    'Issues one or more stamps to a customer loyalty card. Atomic DB transaction, enforced per-card Redis cooldown, per-staff daily limits, and idempotency protection. Accessible to owner, manager, and employee.',
  tags: ['Stamps'],
  request: {
    headers: z.object({
      'idempotency-key': z.string().optional().openapi({
        example: 'idem_crd_01hy4abc123_scan_1',
        description: 'Optional header alternative for the idempotency key',
      }),
    }),
    body: {
      content: {
        'application/json': {
          schema: createStampBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Stamps issued successfully (or replayed idempotent request)',
      content: {
        'application/json': {
          schema: stampResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed or loyalty program not active',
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
      description: 'Forbidden - unauthorized branch or daily limit exceeded',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    404: {
      description: 'Card or branch not found',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    429: {
      description: 'Cooldown active - please wait before stamping this card again',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});
