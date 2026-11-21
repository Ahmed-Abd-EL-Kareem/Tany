import type { Redis } from 'ioredis';
import { getRedisClient } from '@/platform/redis.js';
import {
  analyticsRepository as defaultRepo,
  type AnalyticsRepository,
} from './repository.js';
import {
  buildAnalyticsCacheKey,
  getAnalyticsCache,
  setAnalyticsCache,
} from './cache.js';
import type {
  BranchComparisonResponse,
  DateWindow,
  GetBranchComparisonOptions,
  GetInactiveCustomersOptions,
  GetOverviewKpisOptions,
  GetRewardStatisticsOptions,
  GetStaffPerformanceOptions,
  GetVisitsOverTimeOptions,
  MetricComparison,
  OverviewKpisResponse,
  PaginatedInactiveCustomersResponse,
  PeriodType,
  RewardProgramStats,
  RewardStatisticsResponse,
  RewardStatisticsSummary,
  StaffAnomaly,
  StaffPerformanceItem,
  StaffPerformanceMetrics,
  StaffPerformanceResponse,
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
  redisClient?: Redis;
}

export class AnalyticsService {
  private repo: AnalyticsRepository;
  private redisClient: Redis;

  constructor(deps: AnalyticsServiceDependencies = {}) {
    this.repo = deps.repo ?? defaultRepo;
    this.redisClient = deps.redisClient ?? getRedisClient();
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

  async getStaffPerformance(
    options: GetStaffPerformanceOptions,
  ): Promise<StaffPerformanceResponse> {
    const {
      businessId,
      period = '30d',
      startDate,
      endDate,
      branchId,
      allowedBranchIds,
      referenceDate,
    } = options;

    const { current, periodType } = resolvePeriodWindows(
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

    const rawStaffList = await this.repo.getStaffPerformanceData(
      businessId,
      current,
      branchFilter,
    );

    const staffItems: StaffPerformanceItem[] = rawStaffList.map((s) => {
      let stampTransactions = 0;
      let stampsIssued = 0;
      let stampsVoided = 0;
      let redemptions = 0;
      let voidTransactions = 0;

      for (const tx of s.transactions) {
        if (tx.type === 'stamp') {
          stampTransactions += 1;
          stampsIssued += tx.qty;
        } else if (tx.type === 'void') {
          voidTransactions += 1;
          stampsVoided += tx.qty;
        } else if (tx.type === 'redeem') {
          redemptions += tx.qty;
        }
      }

      const netStamps = Math.max(0, stampsIssued - stampsVoided);
      const metrics: StaffPerformanceMetrics = {
        stampTransactions,
        stampsIssued,
        stampsVoided,
        netStamps,
        redemptions,
        voidTransactions,
      };

      const anomalies = detectStaffAnomalies(s.transactions, metrics);

      return {
        staffId: s.staffId,
        name: s.name,
        email: s.email,
        role: s.role,
        branchIds: s.branchIds,
        isActive: s.isActive,
        metrics,
        anomalies,
      };
    });

    return {
      period: {
        type: periodType,
        startDate: current.startDate.toISOString(),
        endDate: current.endDate.toISOString(),
      },
      branchId,
      staff: staffItems,
    };
  }

  async getRewardStatistics(
    options: GetRewardStatisticsOptions,
  ): Promise<RewardStatisticsResponse> {
    const {
      businessId,
      period = '30d',
      startDate,
      endDate,
      branchId,
      allowedBranchIds,
      referenceDate,
    } = options;

    const { current, periodType } = resolvePeriodWindows(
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

    const { programs, txStats, outstandingStats } =
      await this.repo.getRewardStatisticsData(
        businessId,
        current,
        branchFilter,
      );

    const programList = [...programs];
    const seenProgramIds = new Set(programList.map((p) => p.id));
    for (const [progId] of txStats.entries()) {
      if (!seenProgramIds.has(progId)) {
        seenProgramIds.add(progId);
        programList.push({ id: progId, name: 'Unknown Program' });
      }
    }
    for (const [progId] of outstandingStats.entries()) {
      if (!seenProgramIds.has(progId)) {
        seenProgramIds.add(progId);
        programList.push({ id: progId, name: 'Unknown Program' });
      }
    }

    let totalRewardsIssued = 0;
    let totalRewardsRedeemed = 0;
    let totalRewardsOutstanding = 0;
    let totalVisits = 0;

    const byProgram: RewardProgramStats[] = programList.map((p) => {
      const tx = txStats.get(p.id) ?? {
        rewardsIssued: 0,
        rewardsRedeemed: 0,
        visits: 0,
      };
      const outstanding = outstandingStats.get(p.id) ?? 0;

      totalRewardsIssued += tx.rewardsIssued;
      totalRewardsRedeemed += tx.rewardsRedeemed;
      totalRewardsOutstanding += outstanding;
      totalVisits += tx.visits;

      const avgVisits =
        tx.rewardsIssued > 0
          ? Number((tx.visits / tx.rewardsIssued).toFixed(1))
          : 0;

      return {
        programId: p.id,
        programName: p.name,
        rewardsIssued: tx.rewardsIssued,
        rewardsRedeemed: tx.rewardsRedeemed,
        rewardsOutstanding: outstanding,
        averageVisitsToReward: avgVisits,
      };
    });

    const redemptionRate =
      totalRewardsIssued > 0
        ? Number(((totalRewardsRedeemed / totalRewardsIssued) * 100).toFixed(1))
        : 0;

    const avgVisitsOverall =
      totalRewardsIssued > 0
        ? Number((totalVisits / totalRewardsIssued).toFixed(1))
        : 0;

    const summary: RewardStatisticsSummary = {
      rewardsIssued: totalRewardsIssued,
      rewardsRedeemed: totalRewardsRedeemed,
      rewardsOutstanding: totalRewardsOutstanding,
      redemptionRate,
      averageVisitsToReward: avgVisitsOverall,
    };

    return {
      period: {
        type: periodType,
        startDate: current.startDate.toISOString(),
        endDate: current.endDate.toISOString(),
      },
      branchId,
      summary,
      byProgram,
    };
  }

  async getBranchComparison(
    options: GetBranchComparisonOptions,
  ): Promise<BranchComparisonResponse> {
    const {
      businessId,
      period = '30d',
      startDate,
      endDate,
      referenceDate,
      bypassCache = false,
    } = options;

    const cacheKey = buildAnalyticsCacheKey(businessId, 'branches', {
      period,
      startDate,
      endDate,
    });

    if (!bypassCache) {
      const cached = await getAnalyticsCache<BranchComparisonResponse>(
        cacheKey,
        this.redisClient,
      );
      if (cached) {
        return cached;
      }
    }

    const { current, periodType } = resolvePeriodWindows(
      period,
      startDate,
      endDate,
      referenceDate,
    );

    const branches = await this.repo.getBranchComparisonData(
      businessId,
      current,
    );

    const response: BranchComparisonResponse = {
      period: {
        type: periodType,
        startDate: current.startDate.toISOString(),
        endDate: current.endDate.toISOString(),
      },
      branches,
    };

    if (!bypassCache) {
      await setAnalyticsCache(cacheKey, response, 60, this.redisClient);
    }

    return response;
  }
}

export function detectStaffAnomalies(
  transactions: Array<{ type: string; qty: number; createdAt: Date }>,
  metrics: StaffPerformanceMetrics,
): StaffAnomaly[] {
  const anomalies: StaffAnomaly[] = [];

  // Rule 1: Rapid Stamping (5+ stamps within 5 minutes)
  const stampTimestamps = transactions
    .filter((t) => t.type === 'stamp')
    .map((t) => t.createdAt.getTime())
    .sort((a, b) => a - b);

  const burstThresholdMs = 5 * 60 * 1000;

  for (let i = 0; i <= stampTimestamps.length - 5; i++) {
    const diff = stampTimestamps[i + 4] - stampTimestamps[i];
    if (diff <= burstThresholdMs) {
      anomalies.push({
        type: 'rapid_stamping',
        description: 'Unusual burst of 5+ stamp transactions within 5 minutes',
        severity: 'high',
        detectedAt: new Date(stampTimestamps[i + 4]).toISOString(),
      });
      break;
    }
  }

  // Rule 2: High Void Ratio (>15% voids with minimum 5 stamp transactions)
  if (metrics.stampTransactions >= 5) {
    const voidRate = metrics.voidTransactions / metrics.stampTransactions;
    if (voidRate > 0.15) {
      anomalies.push({
        type: 'high_void_rate',
        description: `High void rate: ${Math.round(voidRate * 100)}% of stamp transactions were voided`,
        severity: 'medium',
      });
    }
  }

  return anomalies;
}

export const analyticsService = new AnalyticsService();
