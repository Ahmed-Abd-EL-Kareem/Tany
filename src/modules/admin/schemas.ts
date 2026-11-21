import { z } from 'zod';
import { paginationQuerySchema, paginationMetaSchema } from '@/platform/pagination.js';
import '@/platform/openapi.js';

export const listAdminBusinessesQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['active', 'suspended']).optional().openapi({ example: 'active' }),
  planSlug: z.string().trim().optional().openapi({ example: 'starter' }),
  search: z.string().trim().optional().openapi({ example: 'Cairo' }),
});

export const listAdminAuditLogsQuerySchema = z.object({
  businessId: z.string().trim().optional().openapi({ example: 'biz_123' }),
  action: z.string().trim().optional().openapi({ example: 'business.suspended' }),
  actorId: z.string().trim().optional().openapi({ example: 'usr_super_1' }),
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
  limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ example: 50 }),
});

export const adminBusinessOwnerSummarySchema = z.object({
  id: z.string().openapi({ example: 'usr_owner_1' }),
  name: z.string().openapi({ example: 'Ahmed Ali' }),
  email: z.string().openapi({ example: 'owner@cairoroastery.eg' }),
});

export const adminBusinessSubscriptionSummarySchema = z.object({
  id: z.string().openapi({ example: 'sub_123' }),
  status: z.string().openapi({ example: 'active' }),
  plan: z.object({
    id: z.string().openapi({ example: 'plan_starter' }),
    name: z.string().openapi({ example: 'Starter' }),
    slug: z.string().openapi({ example: 'starter' }),
    priceEgp: z.number().openapi({ example: 499 }),
  }),
  startsAt: z.string().openapi({ example: '2026-01-01T00:00:00.000Z' }),
  expiresAt: z.string().nullable().openapi({ example: '2026-02-01T00:00:00.000Z' }),
});

export const adminBusinessSummarySchema = z.object({
  id: z.string().openapi({ example: 'biz_123' }),
  name: z.string().openapi({ example: 'Cairo Roastery' }),
  slug: z.string().openapi({ example: 'cairo-roastery' }),
  status: z.string().openapi({ example: 'active' }),
  locale: z.string().openapi({ example: 'ar' }),
  contactEmail: z.string().nullable().openapi({ example: 'contact@cairoroastery.eg' }),
  contactPhone: z.string().nullable().openapi({ example: '+201012345678' }),
  createdAt: z.string().openapi({ example: '2026-01-01T00:00:00.000Z' }),
  updatedAt: z.string().openapi({ example: '2026-01-01T00:00:00.000Z' }),
  owner: adminBusinessOwnerSummarySchema.nullable(),
  subscription: adminBusinessSubscriptionSummarySchema.nullable(),
  metrics: z.object({
    branchesCount: z.number().openapi({ example: 3 }),
    staffCount: z.number().openapi({ example: 5 }),
    programsCount: z.number().openapi({ example: 2 }),
    customersCount: z.number().openapi({ example: 120 }),
  }),
});

export const adminBusinessDetailsSchema = adminBusinessSummarySchema.extend({
  branches: z.object({
    total: z.number().openapi({ example: 3 }),
    active: z.number().openapi({ example: 3 }),
  }),
  staff: z.object({
    total: z.number().openapi({ example: 6 }),
    active: z.number().openapi({ example: 5 }),
  }),
  programs: z.object({
    total: z.number().openapi({ example: 3 }),
    published: z.number().openapi({ example: 2 }),
  }),
  cardsCount: z.number().openapi({ example: 140 }),
  transactionsCount: z.number().openapi({ example: 580 }),
  fullSubscription: z.unknown().nullable(),
});

export const adminListBusinessesResponseSchema = z.object({
  data: z.array(adminBusinessSummarySchema),
  meta: paginationMetaSchema,
});

export const adminBusinessDetailsResponseSchema = z.object({
  data: adminBusinessDetailsSchema,
});

export const adminAuditLogItemSchema = z.object({
  id: z.string().openapi({ example: 'log_01hy4abc123' }),
  actorId: z.string().openapi({ example: 'usr_01hy4user123' }),
  businessId: z.string().nullable().openapi({ example: 'biz_01hy4abc123' }),
  action: z.string().openapi({ example: 'business.suspended' }),
  target: z.string().openapi({ example: 'biz_01hy4abc123' }),
  metadata: z.record(z.string(), z.unknown()).openapi({ example: { reason: 'Violation' } }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-21T17:00:00.000Z' }),
});

export const adminListAuditLogsResponseSchema = z.object({
  data: z.array(adminAuditLogItemSchema),
  meta: paginationMetaSchema,
});

export const platformStatsOverviewSchema = z.object({
  businesses: z.object({
    total: z.number().openapi({ example: 50 }),
    active: z.number().openapi({ example: 45 }),
    suspended: z.number().openapi({ example: 5 }),
  }),
  subscriptions: z.object({
    total: z.number().openapi({ example: 50 }),
    trial: z.number().openapi({ example: 20 }),
    active: z.number().openapi({ example: 25 }),
    grace: z.number().openapi({ example: 2 }),
    expired: z.number().openapi({ example: 3 }),
    cancelled: z.number().openapi({ example: 0 }),
  }),
  revenue: z.object({
    mrrEgp: z.number().openapi({ example: 24500 }),
    activePaidSubscriptionsCount: z.number().openapi({ example: 25 }),
  }),
  loyalty: z.object({
    totalPrograms: z.number().openapi({ example: 60 }),
    totalCustomers: z.number().openapi({ example: 1540 }),
    totalCards: z.number().openapi({ example: 1820 }),
    totalStampsIssued: z.number().openapi({ example: 12500 }),
    totalRewardsRedeemed: z.number().openapi({ example: 1100 }),
  }),
});

export const platformStatsOverviewResponseSchema = z.object({
  data: platformStatsOverviewSchema,
});

export type ListAdminBusinessesQuery = z.infer<typeof listAdminBusinessesQuerySchema>;
export type ListAdminAuditLogsQuery = z.infer<typeof listAdminAuditLogsQuerySchema>;
