import {
  analyticsRepository as defaultRepo,
  type AnalyticsRepository,
} from './repository.js';
import type {
  DateWindow,
  GetInactiveCustomersOptions,
  GetOverviewKpisOptions,
  GetVisitsOverTimeOptions,
  MetricComparison,
  OverviewKpisResponse,
  PaginatedInactiveCustomersResponse,
  PeriodType,
  VisitsBucket,
  VisitsOverTimeResponse,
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

export function formatDateInTimezone(date: Date, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

export function generateDayBuckets(
  startDate: Date,
  endDate: Date,
  timeZone: string,
): string[] {
  const startDayStr = formatDateInTimezone(startDate, timeZone);
  const endDayStr = formatDateInTimezone(endDate, timeZone);

  const [sy, sm, sd] = startDayStr.split('-').map(Number);
  const [ey, em, ed] = endDayStr.split('-').map(Number);

  const curr = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const buckets: string[] = [];

  while (curr.getTime() <= end.getTime()) {
    const y = curr.getUTCFullYear();
    const m = String(curr.getUTCMonth() + 1).padStart(2, '0');
    const d = String(curr.getUTCDate()).padStart(2, '0');
    buckets.push(`${y}-${m}-${d}`);
    curr.setUTCDate(curr.getUTCDate() + 1);
  }

  return buckets;
}

export function generateWeekBuckets(
  startDate: Date,
  endDate: Date,
  timeZone: string,
): string[] {
  const dayBuckets = generateDayBuckets(startDate, endDate, timeZone);
  const weeksSet = new Set<string>();

  for (const dayStr of dayBuckets) {
    const [y, m, d] = dayStr.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const dayOfWeek = date.getUTCDay();
    const diffToMonday = (dayOfWeek + 6) % 7;
    date.setUTCDate(date.getUTCDate() - diffToMonday);

    const wy = date.getUTCFullYear();
    const wm = String(date.getUTCMonth() + 1).padStart(2, '0');
    const wd = String(date.getUTCDate()).padStart(2, '0');
    weeksSet.add(`${wy}-${wm}-${wd}`);
  }

  return Array.from(weeksSet).sort();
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

    let branchFilter: string[] | undefined;
    if (branchId) {
      branchFilter = [branchId];
    } else if (allowedBranchIds) {
      branchFilter = allowedBranchIds;
    }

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

  async getVisitsOverTime(
    options: GetVisitsOverTimeOptions,
  ): Promise<VisitsOverTimeResponse> {
    const {
      businessId,
      interval = 'day',
      period = '30d',
      startDate,
      endDate,
      branchId,
      allowedBranchIds,
      timezone = 'Africa/Cairo',
      referenceDate,
    } = options;

    const { current } = resolvePeriodWindows(
      period,
      startDate,
      endDate,
      referenceDate,
    );

    let branchFilter: string[] | undefined;
    if (branchId) {
      branchFilter = [branchId];
    } else if (allowedBranchIds) {
      branchFilter = allowedBranchIds;
    }

    const rows = await this.repo.getVisitsTimeSeries(
      businessId,
      current,
      interval,
      timezone,
      branchFilter,
    );

    const baseDates =
      interval === 'week'
        ? generateWeekBuckets(current.startDate, current.endDate, timezone)
        : generateDayBuckets(current.startDate, current.endDate, timezone);

    const bucketMap = new Map<string, VisitsBucket>();
    for (const dateStr of baseDates) {
      bucketMap.set(dateStr, {
        date: dateStr,
        visits: 0,
        stamps: 0,
        redemptions: 0,
      });
    }

    for (const row of rows) {
      const existing = bucketMap.get(row.bucketDate);
      if (existing) {
        existing.visits = row.visits;
        existing.stamps = row.stamps;
        existing.redemptions = row.redemptions;
      } else {
        bucketMap.set(row.bucketDate, {
          date: row.bucketDate,
          visits: row.visits,
          stamps: row.stamps,
          redemptions: row.redemptions,
        });
      }
    }

    const buckets = Array.from(bucketMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const totalVisits = buckets.reduce((sum, b) => sum + b.visits, 0);

    return {
      interval,
      timezone,
      startDate: current.startDate.toISOString(),
      endDate: current.endDate.toISOString(),
      branchId,
      totalVisits,
      buckets,
    };
  }

  async getInactiveCustomers(
    options: GetInactiveCustomersOptions,
  ): Promise<PaginatedInactiveCustomersResponse> {
    const {
      businessId,
      inactiveDays = 30,
      stampsToReward,
      branchId,
      allowedBranchIds,
      page = 1,
      limit = 20,
      sortBy = 'lastVisitAt',
      sortOrder = 'asc',
      referenceDate = new Date(),
    } = options;

    let branchFilter: string[] | undefined;
    if (branchId) {
      branchFilter = [branchId];
    } else if (allowedBranchIds) {
      branchFilter = allowedBranchIds;
    }

    return this.repo.getInactiveCustomers(
      businessId,
      {
        inactiveDays,
        stampsToReward,
        branchId,
        page,
        limit,
        sortBy,
        sortOrder,
      },
      branchFilter,
      referenceDate,
    );
  }
}

export const analyticsService = new AnalyticsService();
