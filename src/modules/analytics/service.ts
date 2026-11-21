import {
  analyticsRepository as defaultRepo,
  type AnalyticsRepository,
} from './repository.js';
import type {
  DateWindow,
  GetOverviewKpisOptions,
  MetricComparison,
  OverviewKpisResponse,
  PeriodType,
} from './types.js';

export function calculateChangePercentage(
  current: number,
  previous: number,
): number | null {
  if (previous === 0) {
    if (current === 0) {
      return 0;
    }
    return 100;
  }

  const change = ((current - previous) / previous) * 100;
  return Math.round(change * 100) / 100;
}

export function resolvePeriodWindows(
  period: PeriodType = '30d',
  startDateStr?: string,
  endDateStr?: string,
  referenceDate: Date = new Date(),
): { current: DateWindow; previous: DateWindow; periodType: PeriodType } {
  let currentStart: Date;
  let currentEnd: Date;

  if (period === 'custom') {
    if (!startDateStr) {
      throw new Error('startDate is required when period is custom');
    }
    currentStart = new Date(startDateStr);
    currentEnd = endDateStr ? new Date(endDateStr) : referenceDate;
  } else if (period === 'today') {
    currentEnd = referenceDate;
    currentStart = new Date(currentEnd.getTime() - 24 * 60 * 60 * 1000);
  } else if (period === '7d') {
    currentEnd = referenceDate;
    currentStart = new Date(currentEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (period === '30d') {
    currentEnd = referenceDate;
    currentStart = new Date(currentEnd.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (period === '90d') {
    currentEnd = referenceDate;
    currentStart = new Date(currentEnd.getTime() - 90 * 24 * 60 * 60 * 1000);
  } else if (period === 'month') {
    currentEnd = referenceDate;
    const year = referenceDate.getFullYear();
    const month = referenceDate.getMonth();
    currentStart = new Date(year, month, 1);
  } else if (period === 'year') {
    currentEnd = referenceDate;
    currentStart = new Date(currentEnd.getTime() - 365 * 24 * 60 * 60 * 1000);
  } else {
    currentEnd = referenceDate;
    currentStart = new Date(currentEnd.getTime() - 30 * 24 * 60 * 60 * 1000);
  }

  const durationMs = currentEnd.getTime() - currentStart.getTime();
  const previousEnd = new Date(currentStart.getTime());
  const previousStart = new Date(previousEnd.getTime() - durationMs);

  return {
    current: { startDate: currentStart, endDate: currentEnd },
    previous: { startDate: previousStart, endDate: previousEnd },
    periodType: period,
  };
}

export interface AnalyticsServiceDependencies {
  repo?: AnalyticsRepository;
}

export class AnalyticsService {
  private repo: AnalyticsRepository;

  constructor(deps: AnalyticsServiceDependencies = {}) {
    this.repo = deps.repo ?? defaultRepo;
  }

  async getOverviewKpis(
    options: GetOverviewKpisOptions,
  ): Promise<OverviewKpisResponse> {
    const {
      businessId,
      period = '30d',
      startDate,
      endDate,
      branchId,
      allowedBranchIds,
      referenceDate,
    } = options;

    const { current, previous, periodType } = resolvePeriodWindows(
      period,
      startDate,
      endDate,
      referenceDate,
    );

    // Resolve branch scoping
    let branchFilter: string[] | undefined;
    if (branchId) {
      branchFilter = [branchId];
    } else if (allowedBranchIds) {
      branchFilter = allowedBranchIds;
    }

    // Parallel fetch for current and previous period metrics
    const [
      currTx,
      prevTx,
      currCust,
      prevCust,
    ] = await Promise.all([
      this.repo.getTransactionStats(businessId, current, branchFilter),
      this.repo.getTransactionStats(businessId, previous, branchFilter),
      this.repo.getCustomerStats(businessId, current, branchFilter),
      this.repo.getCustomerStats(businessId, previous, branchFilter),
    ]);

    const currentNetStamps = Math.max(0, currTx.stampsIssued - currTx.stampsVoided);
    const previousNetStamps = Math.max(0, prevTx.stampsIssued - prevTx.stampsVoided);

    const customersMetric: MetricComparison = {
      current: currCust.totalCustomers,
      previous: prevCust.totalCustomers,
      changePercentage: calculateChangePercentage(
        currCust.totalCustomers,
        prevCust.totalCustomers,
      ),
    };

    const newCustomersMetric: MetricComparison = {
      current: currCust.newCustomers,
      previous: prevCust.newCustomers,
      changePercentage: calculateChangePercentage(
        currCust.newCustomers,
        prevCust.newCustomers,
      ),
    };

    const visitsMetric: MetricComparison = {
      current: currTx.visits,
      previous: prevTx.visits,
      changePercentage: calculateChangePercentage(currTx.visits, prevTx.visits),
    };

    const stampsMetric: MetricComparison = {
      current: currentNetStamps,
      previous: previousNetStamps,
      changePercentage: calculateChangePercentage(
        currentNetStamps,
        previousNetStamps,
      ),
    };

    const redemptionsMetric: MetricComparison = {
      current: currTx.redemptions,
      previous: prevTx.redemptions,
      changePercentage: calculateChangePercentage(
        currTx.redemptions,
        prevTx.redemptions,
      ),
    };

    return {
      period: {
        type: periodType,
        current: {
          startDate: current.startDate.toISOString(),
          endDate: current.endDate.toISOString(),
        },
        previous: {
          startDate: previous.startDate.toISOString(),
          endDate: previous.endDate.toISOString(),
        },
      },
      metrics: {
        customers: customersMetric,
        newCustomers: newCustomersMetric,
        visits: visitsMetric,
        stamps: stampsMetric,
        redemptions: redemptionsMetric,
      },
    };
  }
}

export const analyticsService = new AnalyticsService();
