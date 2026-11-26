import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  createStampBodySchema,
  stampResponseSchema,
  createRedemptionBodySchema,
  redemptionResponseSchema,
  voidStampParamsSchema,
  voidStampBodySchema,
  voidResponseSchema,
  listTransactionsQuerySchema,
  paginatedTransactionsResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'BAD_REQUEST' }),
    message: z.string().openapi({ example: 'Validation failed' }),
    details: z.unknown().optional(),
  }),
});

// POST /api/v1/stamps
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

// POST /api/v1/redemptions
registerRoute({
  method: 'post',
  path: '/api/v1/redemptions',
  summary: 'Redeem reward(s)',
  description:
    'Redeems one or more available rewards from a customer loyalty card. Atomic DB transaction, enforced branch boundaries, and idempotency protection. Accessible to owner, manager, and employee.',
  tags: ['Stamps'],
  request: {
    headers: z.object({
      'idempotency-key': z.string().optional().openapi({
        example: 'idem_redeem_01hy4abc123_scan_1',
        description: 'Optional header alternative for the idempotency key',
      }),
    }),
    body: {
      content: {
        'application/json': {
          schema: createRedemptionBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Reward(s) redeemed successfully (or replayed idempotent request)',
      content: {
        'application/json': {
          schema: redemptionResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed or insufficient reward balance',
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
      description: 'Forbidden - unauthorized branch or deactivated staff',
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
  },
});

// POST /api/v1/stamps/{txId}/void
registerRoute({
  method: 'post',
  path: '/api/v1/stamps/{txId}/void',
  summary: 'Void a stamp transaction',
  description:
    'Voids a previously recorded stamp transaction using a compensating transaction record. Reverses stamps and rewards, validates that earned rewards have not already been consumed, and emits stamp.voided. Restricted to manager and owner roles.',
  tags: ['Stamps'],
  request: {
    params: voidStampParamsSchema,
    headers: z.object({
      'idempotency-key': z.string().optional().openapi({
        example: 'idem_void_01hy4abc123_mgr_1',
        description: 'Optional header alternative for the idempotency key',
      }),
    }),
    body: {
      content: {
        'application/json': {
          schema: voidStampBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Transaction voided successfully (or replayed idempotent request)',
      content: {
        'application/json': {
          schema: voidResponseSchema,
        },
      },
    },
    400: {
      description:
        'Validation failed, already voided, non-stamp transaction, or inconsistent balance (e.g. earned reward already redeemed)',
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
      description: 'Forbidden - only manager or owner can void, or branch access denied',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    404: {
      description: 'Transaction or card not found',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});

// GET /api/v1/transactions
registerRoute({
  method: 'get',
  path: '/api/v1/transactions',
  summary: 'List transactions',
  description:
    'Retrieves a paginated list of transactions (stamps, redemptions, voids) with optional filtering by branch, staff, card, type, and date range. Managers are restricted to their assigned branches; owners can view all branches.',
  tags: ['Stamps'],
  request: {
    query: listTransactionsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of transactions',
      content: {
        'application/json': {
          schema: paginatedTransactionsResponseSchema,
        },
      },
    },
    400: {
      description: 'Validation failed on query parameters',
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
      description:
        'Forbidden - only manager or owner can view transactions, or unauthorized branch',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});
