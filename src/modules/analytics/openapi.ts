import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  overviewQuerySchema,
  overviewKpisResponseSchema,
  visitsQuerySchema,
  visitsOverTimeResponseSchema,
  inactiveCustomersQuerySchema,
  inactiveCustomersResponseSchema,
  staffPerformanceQuerySchema,
  staffPerformanceResponseSchema,
  rewardStatisticsQuerySchema,
  rewardStatisticsResponseSchema,
  branchComparisonQuerySchema,
  branchComparisonResponseSchema,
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

registerRoute({
  method: 'get',
  path: '/api/v1/analytics/inactive-customers',
  summary: 'Get Inactive & Near-Reward Customers (Win-Back List)',
  description:
    'Returns a paginated list of customers who have been inactive for N days, with optional filtering for customers within X stamps of earning a reward.',
  tags: ['Analytics'],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  request: {
    query: inactiveCustomersQuerySchema,
  },
  responses: {
    200: {
      description: 'Inactive customers successfully retrieved',
      content: {
        'application/json': {
          schema: inactiveCustomersResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid query parameters or pagination arguments',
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
  path: '/api/v1/analytics/staff',
  summary: 'Get Staff Performance & Anomaly Detection',
  description:
    'Returns per-staff activity metrics (stamps issued, voids, net stamps, redemptions) and rule-based anomaly detection (rapid burst stamping, high void rates) for store owners and managers.',
  tags: ['Analytics'],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  request: {
    query: staffPerformanceQuerySchema,
  },
  responses: {
    200: {
      description: 'Staff performance metrics successfully retrieved',
      content: {
        'application/json': {
          schema: staffPerformanceResponseSchema,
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
  path: '/api/v1/analytics/rewards',
  summary: 'Get Reward Statistics & Liability',
  description:
    'Returns reward statistics (rewards issued, redeemed, outstanding liability, redemption rate, and average visits to earn a reward) overall and broken down by loyalty program.',
  tags: ['Analytics'],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  request: {
    query: rewardStatisticsQuerySchema,
  },
  responses: {
    200: {
      description: 'Reward statistics successfully retrieved',
      content: {
        'application/json': {
          schema: rewardStatisticsResponseSchema,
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
  path: '/api/v1/analytics/branches',
  summary: 'Get Branch Performance Comparison',
  description:
    'Compares activity metrics (customers, visits, stamps issued, voids, net stamps, and redemptions) across all branches of the business. Restricted to store owners.',
  tags: ['Analytics'],
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  request: {
    query: branchComparisonQuerySchema,
  },
  responses: {
    200: {
      description: 'Branch performance comparison metrics successfully retrieved',
      content: {
        'application/json': {
          schema: branchComparisonResponseSchema,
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
      description: 'Forbidden: requires store owner role',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});
