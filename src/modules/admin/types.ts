import type { SubscriptionWithPlan } from '@/modules/subscriptions/types.js';

export interface AdminBusinessOwnerSummary {
  id: string;
  name: string;
  email: string;
}

export interface AdminBusinessSubscriptionSummary {
  id: string;
  status: string;
  plan: {
    id: string;
    name: string;
    slug: string;
    priceEgp: number;
  };
  startsAt: string;
  expiresAt: string | null;
}

export interface AdminBusinessSummaryDto {
  id: string;
  name: string;
  slug: string;
  status: string;
  locale: string;
  contactEmail: string | null;
  contactPhone: string | null;
  createdAt: string;
  updatedAt: string;
  owner: AdminBusinessOwnerSummary | null;
  subscription: AdminBusinessSubscriptionSummary | null;
  metrics: {
    branchesCount: number;
    staffCount: number;
    programsCount: number;
    customersCount: number;
  };
}

export interface AdminBusinessDetailsDto extends AdminBusinessSummaryDto {
  branches: {
    total: number;
    active: number;
  };
  staff: {
    total: number;
    active: number;
  };
  programs: {
    total: number;
    published: number;
  };
  cardsCount: number;
  transactionsCount: number;
  fullSubscription: SubscriptionWithPlan | null;
}

export interface ListAdminBusinessesFilter {
  status?: 'active' | 'suspended';
  planSlug?: string;
  search?: string;
  page: number;
  limit: number;
}

export interface ListAdminAuditLogsFilter {
  businessId?: string;
  action?: string;
  actorId?: string;
  page: number;
  limit: number;
}

export interface PlatformStatsOverviewDto {
  businesses: {
    total: number;
    active: number;
    suspended: number;
  };
  subscriptions: {
    total: number;
    trial: number;
    active: number;
    grace: number;
    expired: number;
    cancelled: number;
  };
  revenue: {
    mrrEgp: number;
    activePaidSubscriptionsCount: number;
  };
  loyalty: {
    totalPrograms: number;
    totalCustomers: number;
    totalCards: number;
    totalStampsIssued: number;
    totalRewardsRedeemed: number;
  };
}

export interface ImpersonateUserInput {
  reason: string;
  durationMinutes?: number;
  businessId?: string;
}

export interface ImpersonateSessionDto {
  sessionToken: string;
  expiresAt: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
  businessId: string | null;
}

export interface StopImpersonatingDto {
  success: boolean;
  message: string;
}

