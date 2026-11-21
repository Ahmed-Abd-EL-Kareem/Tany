import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  overviewQuerySchema,
  overviewKpisResponseSchema,
  visitsQuerySchema,
  visitsOverTimeResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'BAD_REQUEST' }),
    message: z.string().openapi({ example: 'Invalid query parameters' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/analytics/overview',
  summary: 'Get Business Overview KPIs',
  description:
    'Returns top-level business retention and activity KPIs (customers, new customers, visits, stamps, redemptions) with period-over-period comparisons for store owners and managers.',
  tags: ['Analytics'],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  request: {
    query: overviewQuerySchema,
  },
  responses: {
    200: {
      description: 'Overview KPIs successfully retrieved',
      content: {
        'application/json': {
          schema: overviewKpisResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters or date range',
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
      description: 'Forbidden: insufficient role or unauthorized branch access',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/analytics/visits',
  summary: 'Get Visits Over Time',
  description:
    'Returns a time-series aggregation of customer visits (stamps and redemptions) bucketed by day or week with timezone normalization (Africa/Cairo default) and zero-padded empty ranges.',
  tags: ['Analytics'],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  request: {
    query: visitsQuerySchema,
  },
  responses: {
    200: {
      description: 'Visits time series successfully retrieved',
      content: {
        'application/json': {
          schema: visitsOverTimeResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters, interval, or date range',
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
      description: 'Forbidden: insufficient role or unauthorized branch access',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});
