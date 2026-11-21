export type PeriodType = 'today' | '7d' | '30d' | '90d' | 'month' | 'year' | 'custom';
export type IntervalType = 'day' | 'week';

export interface DateWindow {
  startDate: Date;
  endDate: Date;
}

export interface MetricComparison {
  current: number;
  previous: number;
  changePercentage: number | null;
}

export interface OverviewMetrics {
  customers: MetricComparison;
  newCustomers: MetricComparison;
  visits: MetricComparison;
  stamps: MetricComparison;
  redemptions: MetricComparison;
}

export interface OverviewKpisResponse {
  period: {
    type: PeriodType;
    current: {
      startDate: string;
      endDate: string;
    };
    previous: {
      startDate: string;
      endDate: string;
    };
  };
  metrics: OverviewMetrics;
}

export interface GetOverviewKpisOptions {
  businessId: string;
  period?: PeriodType;
  startDate?: string;
  endDate?: string;
  branchId?: string;
  allowedBranchIds?: string[];
  referenceDate?: Date;
}

export interface PeriodTransactionStats {
  stampsIssued: number;
  stampsVoided: number;
  redemptions: number;
  visits: number;
}

export interface CustomerStats {
  totalCustomers: number;
  newCustomers: number;
}

export interface VisitsBucket {
  date: string;
  visits: number;
  stamps: number;
  redemptions: number;
}

export interface VisitsOverTimeResponse {
  interval: IntervalType;
  timezone: string;
  startDate: string;
  endDate: string;
  branchId?: string;
  totalVisits: number;
  buckets: VisitsBucket[];
}

export interface GetVisitsOverTimeOptions {
  businessId: string;
  interval?: IntervalType;
  period?: PeriodType;
  startDate?: string;
  endDate?: string;
  branchId?: string;
  allowedBranchIds?: string[];
  timezone?: string;
  referenceDate?: Date;
}

export interface InactiveCustomerItem {
  customerId: string;
  name: string;
  phone: string;
  marketingConsent: boolean;
  cardId: string;
  programId: string;
  programName: string;
  stamps: number;
  stampsRequired: number;
  stampsToReward: number;
  rewardsAvailable: number;
  lastVisitAt: string | null;
  daysInactive: number;
}

export interface InactiveCustomersFilter {
  inactiveDays: number;
  stampsToReward?: number;
  branchId?: string;
  page: number;
  limit: number;
  sortBy: 'lastVisitAt' | 'stamps' | 'name';
  sortOrder: 'asc' | 'desc';
}

export interface GetInactiveCustomersOptions {
  businessId: string;
  inactiveDays?: number;
  stampsToReward?: number;
  branchId?: string;
  allowedBranchIds?: string[];
  page?: number;
  limit?: number;
  sortBy?: 'lastVisitAt' | 'stamps' | 'name';
  sortOrder?: 'asc' | 'desc';
  referenceDate?: Date;
}

export interface PaginatedInactiveCustomersResponse {
  items: InactiveCustomerItem[];
  total: number;
}

export type StaffAnomalyType = 'rapid_stamping' | 'high_void_rate' | 'daily_limit_exceeded';

export interface StaffAnomaly {
  type: StaffAnomalyType;
  description: string;
  severity: 'low' | 'medium' | 'high';
  detectedAt?: string;
}

export interface StaffPerformanceMetrics {
  stampTransactions: number;
  stampsIssued: number;
  stampsVoided: number;
  netStamps: number;
  redemptions: number;
  voidTransactions: number;
}

export interface StaffPerformanceItem {
  staffId: string;
  name: string;
  email: string;
  role: string;
  branchIds: string[];
  isActive: boolean;
  metrics: StaffPerformanceMetrics;
  anomalies: StaffAnomaly[];
}

export interface StaffPerformanceResponse {
  period: {
    type: PeriodType;
    startDate: string;
    endDate: string;
  };
  branchId?: string;
  staff: StaffPerformanceItem[];
}

export interface GetStaffPerformanceOptions {
  businessId: string;
  period?: PeriodType;
  startDate?: string;
  endDate?: string;
  branchId?: string;
  allowedBranchIds?: string[];
  referenceDate?: Date;
}

export interface RawStaffProfileWithTransactions {
  staffId: string;
  name: string;
  email: string;
  role: string;
  branchIds: string[];
  isActive: boolean;
  transactions: Array<{
    type: string;
    qty: number;
    createdAt: Date;
  }>;
}

export interface RewardProgramStats {
  programId: string;
  programName: string;
  rewardsIssued: number;
  rewardsRedeemed: number;
  rewardsOutstanding: number;
  averageVisitsToReward: number;
}

export interface RewardStatisticsSummary {
  rewardsIssued: number;
  rewardsRedeemed: number;
  rewardsOutstanding: number;
  redemptionRate: number;
  averageVisitsToReward: number;
}

export interface RewardStatisticsResponse {
  period: {
    type: PeriodType;
    startDate: string;
    endDate: string;
  };
  branchId?: string;
  summary: RewardStatisticsSummary;
  byProgram: RewardProgramStats[];
}

export interface GetRewardStatisticsOptions {
  businessId: string;
  period?: PeriodType;
  startDate?: string;
  endDate?: string;
  branchId?: string;
  allowedBranchIds?: string[];
  referenceDate?: Date;
}

export interface RawProgramRewardStats {
  programId: string;
  programName: string;
  rewardsIssued: number;
  rewardsRedeemed: number;
  visits: number;
}

export interface BranchPerformanceItem {
  branchId: string;
  name: string;
  address: string | null;
  isActive: boolean;
  customers: number;
  visits: number;
  stampsIssued: number;
  stampsVoided: number;
  netStamps: number;
  redemptions: number;
}

export interface BranchComparisonResponse {
  period: {
    type: PeriodType;
    startDate: string;
    endDate: string;
  };
  branches: BranchPerformanceItem[];
}

export interface GetBranchComparisonOptions {
  businessId: string;
  period?: PeriodType;
  startDate?: string;
  endDate?: string;
  referenceDate?: Date;
  bypassCache?: boolean;
}


