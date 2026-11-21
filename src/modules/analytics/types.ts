export type PeriodType = 'today' | '7d' | '30d' | '90d' | 'month' | 'year' | 'custom';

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
