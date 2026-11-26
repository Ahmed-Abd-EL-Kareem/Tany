import { z } from 'zod';
import '@/platform/openapi.js';
import { paginationMetaSchema } from '@/platform/pagination.js';

export const periodEnum = z.enum(['today', '7d', '30d', '90d', 'month', 'year', 'custom']);

export const intervalEnum = z.enum(['day', 'week']);

const isoDateString = z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
  message: 'Invalid date format (must be a parseable ISO date string)',
});

const timezoneString = z
  .string()
  .default('Africa/Cairo')
  .refine(
    (tz) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Invalid IANA timezone identifier' },
  );

export const overviewQuerySchema = z
  .object({
    period: periodEnum.default('30d').openapi({
      description: 'Preset period or custom date range',
      example: '30d',
    }),
    startDate: isoDateString.optional().openapi({
      description: 'ISO 8601 start date (required for custom period)',
      example: '2026-10-01T00:00:00.000Z',
    }),
    endDate: isoDateString.optional().openapi({
      description: 'ISO 8601 end date (defaults to current time if startDate provided)',
      example: '2026-10-31T23:59:59.999Z',
    }),
    branchId: z.string().min(1).optional().openapi({
      description: 'Optional branch ID filter',
      example: 'br_cairo_main',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.period === 'custom') {
      if (!data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate is required when period is custom',
        });
      }
    }
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      if (start > end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate cannot be after endDate',
        });
      }
      const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
      if (end - start > maxSpanMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'Date range cannot exceed 366 days',
        });
      }
    }
  });

export type OverviewQueryInput = z.infer<typeof overviewQuerySchema>;

export const metricComparisonSchema = z.object({
  current: z.number().int().openapi({ example: 120 }),
  previous: z.number().int().openapi({ example: 100 }),
  changePercentage: z.number().nullable().openapi({ example: 20.0 }),
});

export const overviewKpisResponseSchema = z.object({
  data: z.object({
    period: z.object({
      type: periodEnum.openapi({ example: '30d' }),
      current: z.object({
        startDate: z.string().openapi({ example: '2026-10-22T00:00:00.000Z' }),
        endDate: z.string().openapi({ example: '2026-11-21T00:00:00.000Z' }),
      }),
      previous: z.object({
        startDate: z.string().openapi({ example: '2026-09-22T00:00:00.000Z' }),
        endDate: z.string().openapi({ example: '2026-10-22T00:00:00.000Z' }),
      }),
    }),
    metrics: z.object({
      customers: metricComparisonSchema,
      newCustomers: metricComparisonSchema,
      visits: metricComparisonSchema,
      stamps: metricComparisonSchema,
      redemptions: metricComparisonSchema,
    }),
  }),
});

export const visitsQuerySchema = z
  .object({
    interval: intervalEnum.default('day').openapi({
      description: 'Bucketing interval: day or week',
      example: 'day',
    }),
    period: periodEnum.default('30d').openapi({
      description: 'Preset period or custom date range',
      example: '30d',
    }),
    startDate: isoDateString.optional().openapi({
      description: 'ISO 8601 start date (required for custom period)',
      example: '2026-10-01T00:00:00.000Z',
    }),
    endDate: isoDateString.optional().openapi({
      description: 'ISO 8601 end date (defaults to current time if startDate provided)',
      example: '2026-10-31T23:59:59.999Z',
    }),
    branchId: z.string().min(1).optional().openapi({
      description: 'Optional branch ID filter',
      example: 'br_cairo_main',
    }),
    timezone: timezoneString.openapi({
      description: 'IANA timezone for daily/weekly boundaries (default Africa/Cairo)',
      example: 'Africa/Cairo',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.period === 'custom') {
      if (!data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate is required when period is custom',
        });
      }
    }
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      if (start > end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate cannot be after endDate',
        });
      }
      const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
      if (end - start > maxSpanMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'Date range cannot exceed 366 days',
        });
      }
    }
  });

export type VisitsQueryInput = z.infer<typeof visitsQuerySchema>;

export const visitsBucketSchema = z.object({
  date: z.string().openapi({ example: '2026-11-01' }),
  visits: z.number().int().openapi({ example: 45 }),
  stamps: z.number().int().openapi({ example: 70 }),
  redemptions: z.number().int().openapi({ example: 5 }),
});

export const visitsOverTimeResponseSchema = z.object({
  data: z.object({
    interval: intervalEnum.openapi({ example: 'day' }),
    timezone: z.string().openapi({ example: 'Africa/Cairo' }),
    startDate: z.string().openapi({ example: '2026-10-22T12:00:00.000Z' }),
    endDate: z.string().openapi({ example: '2026-11-21T12:00:00.000Z' }),
    branchId: z.string().optional().openapi({ example: 'br_cairo_main' }),
    totalVisits: z.number().int().openapi({ example: 350 }),
    buckets: z.array(visitsBucketSchema),
  }),
});

export const inactiveCustomersQuerySchema = z.object({
  inactiveDays: z.coerce.number().int().min(1).default(30).openapi({
    description: 'Minimum days of inactivity (no visits)',
    example: 30,
  }),
  stampsToReward: z.coerce.number().int().min(1).optional().openapi({
    description: 'Filter customers within X stamps of earning a reward',
    example: 2,
  }),
  branchId: z.string().min(1).optional().openapi({
    description: 'Optional branch ID filter',
    example: 'br_cairo_main',
  }),
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
  limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
  sortBy: z.enum(['lastVisitAt', 'stamps', 'name']).default('lastVisitAt').openapi({
    description: 'Sort field',
    example: 'lastVisitAt',
  }),
  sortOrder: z.enum(['asc', 'desc']).default('asc').openapi({
    description: 'Sort order: asc or desc',
    example: 'asc',
  }),
});

export type InactiveCustomersQueryInput = z.infer<typeof inactiveCustomersQuerySchema>;

export const inactiveCustomerItemSchema = z.object({
  customerId: z.string().openapi({ example: 'cst_123' }),
  name: z.string().openapi({ example: 'Omar Ali' }),
  phone: z.string().openapi({ example: '+201012345678' }),
  marketingConsent: z.boolean().openapi({ example: true }),
  cardId: z.string().openapi({ example: 'crd_456' }),
  programId: z.string().openapi({ example: 'prg_789' }),
  programName: z.string().openapi({ example: 'Coffee Stamp Card' }),
  stamps: z.number().int().openapi({ example: 8 }),
  stampsRequired: z.number().int().openapi({ example: 10 }),
  stampsToReward: z.number().int().openapi({ example: 2 }),
  rewardsAvailable: z.number().int().openapi({ example: 0 }),
  lastVisitAt: z.string().nullable().openapi({ example: '2026-10-15T14:30:00.000Z' }),
  daysInactive: z.number().int().openapi({ example: 37 }),
});

export const inactiveCustomersResponseSchema = z.object({
  data: z.array(inactiveCustomerItemSchema),
  meta: paginationMetaSchema,
});

export const staffPerformanceQuerySchema = z
  .object({
    period: periodEnum.default('30d').openapi({
      description: 'Preset period or custom date range',
      example: '30d',
    }),
    startDate: isoDateString.optional().openapi({
      description: 'ISO 8601 start date (required for custom period)',
      example: '2026-10-01T00:00:00.000Z',
    }),
    endDate: isoDateString.optional().openapi({
      description: 'ISO 8601 end date (defaults to current time if startDate provided)',
      example: '2026-10-31T23:59:59.999Z',
    }),
    branchId: z.string().min(1).optional().openapi({
      description: 'Optional branch ID filter',
      example: 'br_cairo_main',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.period === 'custom') {
      if (!data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate is required when period is custom',
        });
      }
    }
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      if (start > end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate cannot be after endDate',
        });
      }
      const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
      if (end - start > maxSpanMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'Date range cannot exceed 366 days',
        });
      }
    }
  });

export type StaffPerformanceQueryInput = z.infer<typeof staffPerformanceQuerySchema>;

export const staffAnomalySchema = z.object({
  type: z.enum(['rapid_stamping', 'high_void_rate', 'daily_limit_exceeded']).openapi({
    example: 'rapid_stamping',
  }),
  description: z
    .string()
    .openapi({ example: 'Unusual burst of 5+ stamp transactions within 5 minutes' }),
  severity: z.enum(['low', 'medium', 'high']).openapi({ example: 'high' }),
  detectedAt: z.string().optional().openapi({ example: '2026-11-20T14:32:00.000Z' }),
});

export const staffPerformanceItemSchema = z.object({
  staffId: z.string().openapi({ example: 'usr_staff_123' }),
  name: z.string().openapi({ example: 'Karim Cashier' }),
  email: z.string().openapi({ example: 'karim@cafe.eg' }),
  role: z.string().openapi({ example: 'employee' }),
  branchIds: z.array(z.string()).openapi({ example: ['br_main'] }),
  isActive: z.boolean().openapi({ example: true }),
  metrics: z.object({
    stampTransactions: z.number().int().openapi({ example: 45 }),
    stampsIssued: z.number().int().openapi({ example: 60 }),
    stampsVoided: z.number().int().openapi({ example: 2 }),
    netStamps: z.number().int().openapi({ example: 58 }),
    redemptions: z.number().int().openapi({ example: 4 }),
    voidTransactions: z.number().int().openapi({ example: 1 }),
  }),
  anomalies: z.array(staffAnomalySchema),
});

export const staffPerformanceResponseSchema = z.object({
  data: z.object({
    period: z.object({
      type: periodEnum.openapi({ example: '30d' }),
      startDate: z.string().openapi({ example: '2026-10-22T12:00:00.000Z' }),
      endDate: z.string().openapi({ example: '2026-11-21T12:00:00.000Z' }),
    }),
    branchId: z.string().optional().openapi({ example: 'br_cairo_main' }),
    staff: z.array(staffPerformanceItemSchema),
  }),
});

export const rewardStatisticsQuerySchema = z
  .object({
    period: periodEnum.default('30d').openapi({
      description: 'Aggregation period (today, 7d, 30d, 90d, custom)',
      example: '30d',
    }),
    startDate: isoDateString.optional().openapi({
      description: 'Start date for custom period (inclusive ISO 8601 string)',
      example: '2026-10-01T00:00:00.000Z',
    }),
    endDate: isoDateString.optional().openapi({
      description: 'End date for custom period (inclusive ISO 8601 string)',
      example: '2026-10-31T23:59:59.999Z',
    }),
    branchId: z.string().min(1).optional().openapi({
      description: 'Optional branch ID filter',
      example: 'br_cairo_main',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.period === 'custom') {
      if (!data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate is required when period is custom',
        });
      }
    }
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      if (start > end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate cannot be after endDate',
        });
      }
      const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
      if (end - start > maxSpanMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'Date range cannot exceed 366 days',
        });
      }
    }
  });

export type RewardStatisticsQueryInput = z.infer<typeof rewardStatisticsQuerySchema>;

export const rewardProgramStatsSchema = z.object({
  programId: z.string().openapi({ example: 'prg_coffee_rewards' }),
  programName: z.string().openapi({ example: 'Coffee Loyalty Stamp Card' }),
  rewardsIssued: z.number().int().openapi({ example: 25 }),
  rewardsRedeemed: z.number().int().openapi({ example: 20 }),
  rewardsOutstanding: z.number().int().openapi({ example: 5 }),
  averageVisitsToReward: z.number().openapi({ example: 10.2 }),
});

export const rewardStatisticsSummarySchema = z.object({
  rewardsIssued: z.number().int().openapi({ example: 25 }),
  rewardsRedeemed: z.number().int().openapi({ example: 20 }),
  rewardsOutstanding: z.number().int().openapi({ example: 5 }),
  redemptionRate: z.number().openapi({ example: 80 }),
  averageVisitsToReward: z.number().openapi({ example: 10.2 }),
});

export const rewardStatisticsResponseSchema = z.object({
  data: z.object({
    period: z.object({
      type: periodEnum.openapi({ example: '30d' }),
      startDate: z.string().openapi({ example: '2026-10-22T12:00:00.000Z' }),
      endDate: z.string().openapi({ example: '2026-11-21T12:00:00.000Z' }),
    }),
    branchId: z.string().optional().openapi({ example: 'br_cairo_main' }),
    summary: rewardStatisticsSummarySchema,
    byProgram: z.array(rewardProgramStatsSchema),
  }),
});

export const branchComparisonQuerySchema = z
  .object({
    period: periodEnum.default('30d').openapi({
      description: 'Aggregation period (today, 7d, 30d, 90d, custom)',
      example: '30d',
    }),
    startDate: isoDateString.optional().openapi({
      description: 'Start date for custom period (inclusive ISO 8601 string)',
      example: '2026-10-01T00:00:00.000Z',
    }),
    endDate: isoDateString.optional().openapi({
      description: 'End date for custom period (inclusive ISO 8601 string)',
      example: '2026-10-31T23:59:59.999Z',
    }),
  })
  .superRefine((data, ctx) => {
    if (data.period === 'custom') {
      if (!data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate is required when period is custom',
        });
      }
    }
    if (data.startDate && data.endDate) {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      if (start > end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate cannot be after endDate',
        });
      }
      const maxSpanMs = 366 * 24 * 60 * 60 * 1000;
      if (end - start > maxSpanMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'Date range cannot exceed 366 days',
        });
      }
    }
  });

export type BranchComparisonQueryInput = z.infer<typeof branchComparisonQuerySchema>;

export const branchPerformanceItemSchema = z.object({
  branchId: z.string().openapi({ example: 'br_cairo_nasr_city' }),
  name: z.string().openapi({ example: 'Nasr City Branch' }),
  address: z.string().nullable().openapi({ example: '12 Abbas El Akkad St' }),
  isActive: z.boolean().openapi({ example: true }),
  customers: z.number().int().openapi({ example: 120 }),
  visits: z.number().int().openapi({ example: 450 }),
  stampsIssued: z.number().int().openapi({ example: 600 }),
  stampsVoided: z.number().int().openapi({ example: 10 }),
  netStamps: z.number().int().openapi({ example: 590 }),
  redemptions: z.number().int().openapi({ example: 35 }),
});

export const branchComparisonResponseSchema = z.object({
  data: z.object({
    period: z.object({
      type: periodEnum.openapi({ example: '30d' }),
      startDate: z.string().openapi({ example: '2026-10-22T12:00:00.000Z' }),
      endDate: z.string().openapi({ example: '2026-11-21T12:00:00.000Z' }),
    }),
    branches: z.array(branchPerformanceItemSchema),
  }),
});
