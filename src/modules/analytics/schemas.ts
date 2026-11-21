import { z } from 'zod';
import '@/platform/openapi.js';

export const periodEnum = z.enum([
  'today',
  '7d',
  '30d',
  '90d',
  'month',
  'year',
  'custom',
]);

export const intervalEnum = z.enum(['day', 'week']);

const isoDateString = z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
  message: 'Invalid date format (must be a parseable ISO date string)',
});

const timezoneString = z.string().default('Africa/Cairo').refine(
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
