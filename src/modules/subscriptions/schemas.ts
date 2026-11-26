import { z } from 'zod';
import '@/platform/openapi.js';

export const planLimitsSchema = z
  .object({
    maxBranches: z
      .number()
      .int()
      .refine((n) => n === -1 || n >= 1, {
        message: 'maxBranches must be -1 (unlimited) or at least 1',
      })
      .openapi({ example: 3, description: 'Maximum branches allowed (-1 for unlimited)' }),
    maxStaff: z
      .number()
      .int()
      .refine((n) => n === -1 || n >= 1, {
        message: 'maxStaff must be -1 (unlimited) or at least 1',
      })
      .openapi({ example: 5, description: 'Maximum staff allowed (-1 for unlimited)' }),
    maxPrograms: z
      .number()
      .int()
      .refine((n) => n === -1 || n >= 1, {
        message: 'maxPrograms must be -1 (unlimited) or at least 1',
      })
      .openapi({ example: 2, description: 'Maximum active programs allowed (-1 for unlimited)' }),
    maxMonthlyMessages: z
      .number()
      .int()
      .refine((n) => n === -1 || n >= 0, {
        message: 'maxMonthlyMessages must be -1 (unlimited) or at least 0',
      })
      .optional()
      .openapi({
        example: 500,
        description: 'Maximum outbound messages allowed per month (-1 for unlimited)',
      }),
    features: z
      .record(z.string(), z.boolean())
      .default({})
      .openapi({
        example: { analytics: true, export: true, customBranding: true },
        description: 'Map of feature flags enabled for this plan tier',
      }),
  })
  .strict();

export const planSchema = z.object({
  id: z.string().openapi({ example: 'plan_01hy4abc123' }),
  name: z.string().openapi({ example: 'Starter Plan' }),
  slug: z.string().openapi({ example: 'starter' }),
  description: z.string().nullable().openapi({ example: 'Great for single shop owners' }),
  priceEgp: z.number().int().openapi({ example: 499 }),
  billingPeriod: z.enum(['monthly', 'yearly', 'custom']).openapi({ example: 'monthly' }),
  limits: planLimitsSchema,
  isTrial: z.boolean().openapi({ example: false }),
  isActive: z.boolean().openapi({ example: true }),
  createdAt: z.string().or(z.date()).openapi({ example: '2026-11-21T12:00:00.000Z' }),
  updatedAt: z.string().or(z.date()).openapi({ example: '2026-11-21T12:00:00.000Z' }),
});

export const createPlanBodySchema = z
  .object({
    name: z.string().trim().min(2).max(100).openapi({ example: 'Growth' }),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]+$/, 'Slug must consist of lowercase letters, numbers, and hyphens')
      .min(2)
      .max(50)
      .openapi({ example: 'growth' }),
    description: z
      .string()
      .trim()
      .max(500)
      .optional()
      .openapi({ example: 'For growing businesses' }),
    priceEgp: z.number().int().min(0, 'Price must be non-negative').openapi({ example: 999 }),
    billingPeriod: z
      .enum(['monthly', 'yearly', 'custom'])
      .default('monthly')
      .openapi({ example: 'monthly' }),
    limits: planLimitsSchema,
    isTrial: z.boolean().default(false).openapi({ example: false }),
    isActive: z.boolean().default(true).openapi({ example: true }),
  })
  .strict();

export const updatePlanBodySchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional().openapi({ example: 'Growth Plus' }),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]+$/, 'Slug must consist of lowercase letters, numbers, and hyphens')
      .min(2)
      .max(50)
      .optional()
      .openapi({ example: 'growth-plus' }),
    description: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .openapi({ example: 'Updated description' }),
    priceEgp: z
      .number()
      .int()
      .min(0, 'Price must be non-negative')
      .optional()
      .openapi({ example: 1099 }),
    billingPeriod: z
      .enum(['monthly', 'yearly', 'custom'])
      .optional()
      .openapi({ example: 'monthly' }),
    limits: planLimitsSchema.optional(),
    isTrial: z.boolean().optional().openapi({ example: false }),
    isActive: z.boolean().optional().openapi({ example: true }),
  })
  .strict();

export const planListResponseSchema = z.object({
  data: z.array(planSchema),
});

export const planResponseSchema = z.object({
  data: planSchema,
});

export const subscriptionStatusEnum = z.enum(['trial', 'active', 'grace', 'expired', 'cancelled']);

export const paymentMethodEnum = z.enum(['instapay', 'bank_transfer', 'cash', 'complimentary']);

export const subscriptionSchema = z.object({
  id: z.string().openapi({ example: 'sub_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  planId: z.string().openapi({ example: 'plan_01hy4abc123' }),
  status: subscriptionStatusEnum.openapi({ example: 'active' }),
  startsAt: z.string().or(z.date()).openapi({ example: '2026-11-21T12:00:00.000Z' }),
  expiresAt: z.string().or(z.date()).nullable().openapi({ example: '2026-12-21T12:00:00.000Z' }),
  paymentMethod: z.string().nullable().openapi({ example: 'instapay' }),
  paymentReference: z.string().nullable().openapi({ example: 'IP-20261121-8842' }),
  notes: z.string().nullable().openapi({ example: 'Paid 3 months via InstaPay' }),
  createdAt: z.string().or(z.date()).openapi({ example: '2026-11-21T12:00:00.000Z' }),
  updatedAt: z.string().or(z.date()).openapi({ example: '2026-11-21T12:00:00.000Z' }),
  plan: planSchema.optional(),
});

export const activateSubscriptionBodySchema = z
  .object({
    planId: z.string().trim().min(1).optional().openapi({
      example: 'plan_growth_123',
      description: 'Target plan ID (defaults to current plan if extending)',
    }),
    paymentMethod: paymentMethodEnum.openapi({ example: 'instapay' }),
    paymentReference: z
      .string()
      .trim()
      .max(100)
      .optional()
      .openapi({ example: 'IP-20261121-8842' }),
    notes: z
      .string()
      .trim()
      .max(500)
      .optional()
      .openapi({ example: 'Payment verified via InstaPay' }),
    durationDays: z.number().int().min(1).max(3650).optional().openapi({ example: 30 }),
    months: z.number().int().min(1).max(120).optional().openapi({ example: 1 }),
  })
  .strict();

export const cancelSubscriptionBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(500)
      .optional()
      .openapi({ example: 'Merchant requested cancellation' }),
  })
  .strict();

export const subscriptionResponseSchema = z.object({
  data: subscriptionSchema,
});

export const businessIdParamSchema = z.object({
  id: z.string().openapi({ example: 'biz_01hy4abc123', description: 'Business ID' }),
});
