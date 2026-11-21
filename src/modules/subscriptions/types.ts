export interface PlanLimits {
  maxBranches: number; // -1 for unlimited, or >= 1
  maxStaff: number; // -1 for unlimited, or >= 1
  maxPrograms: number; // -1 for unlimited, or >= 1
  features: Record<string, boolean>;
}

export type BillingPeriod = 'monthly' | 'yearly' | 'custom';

export type SubscriptionStatus = 'trial' | 'active' | 'grace' | 'expired' | 'cancelled';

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
