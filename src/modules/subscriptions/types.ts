import type { Plan, Subscription } from '@/db/schema/subscriptions.js';

export interface PlanLimits {
  maxBranches: number; // -1 for unlimited, or >= 1
  maxStaff: number; // -1 for unlimited, or >= 1
  maxPrograms: number; // -1 for unlimited, or >= 1
  features: Record<string, boolean>;
}

export type BillingPeriod = 'monthly' | 'yearly' | 'custom';

export type SubscriptionStatus = 'trial' | 'active' | 'grace' | 'expired' | 'cancelled';

export type PaymentMethod = 'instapay' | 'bank_transfer' | 'cash' | 'complimentary';

export interface CreatePlanDTO {
  name: string;
  slug: string;
  description?: string | null;
  priceEgp: number;
  billingPeriod?: BillingPeriod;
  limits: PlanLimits;
  isTrial?: boolean;
  isActive?: boolean;
}

export interface UpdatePlanDTO {
  name?: string;
  slug?: string;
  description?: string | null;
  priceEgp?: number;
  billingPeriod?: BillingPeriod;
  limits?: PlanLimits;
  isTrial?: boolean;
  isActive?: boolean;
}

export interface ActivateSubscriptionDTO {
  planId?: string;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  notes?: string;
  durationDays?: number;
  months?: number;
}

export interface CancelSubscriptionDTO {
  reason?: string;
}

export interface SubscriptionWithPlan extends Subscription {
  plan: Plan;
}
