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
