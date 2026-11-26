import { describe, it, expect, vi } from 'vitest';
import {
  calculateChangePercentage,
  resolvePeriodWindows,
  AnalyticsService,
} from '@/modules/analytics/service.js';
import type { AnalyticsRepository } from '@/modules/analytics/repository.js';

describe('AnalyticsService Unit Tests', () => {
  describe('calculateChangePercentage', () => {
    it('calculates positive growth percentage correctly', () => {
      expect(calculateChangePercentage(150, 100)).toBe(50);
      expect(calculateChangePercentage(200, 100)).toBe(100);
    });

    it('calculates negative contraction percentage correctly', () => {
      expect(calculateChangePercentage(80, 100)).toBe(-20);
      expect(calculateChangePercentage(0, 100)).toBe(-100);
    });

    it('handles zero baselines gracefully', () => {
      // 0 to 0 => 0%
      expect(calculateChangePercentage(0, 0)).toBe(0);
      // 0 to positive => 100% (baseline surge)
      expect(calculateChangePercentage(10, 0)).toBe(100);
      expect(calculateChangePercentage(1, 0)).toBe(100);
    });

    it('rounds percentages to 2 decimal places', () => {
      // (1 - 3) / 3 * 100 = -66.6666...
      expect(calculateChangePercentage(1, 3)).toBe(-66.67);
      // (2 - 3) / 3 * 100 = -33.3333...
      expect(calculateChangePercentage(2, 3)).toBe(-33.33);
    });
  });

  describe('resolvePeriodWindows', () => {
    const fixedNow = new Date('2026-11-21T12:00:00.000Z');

    it('resolves 7d preset correctly', () => {
      const { current, previous, periodType } = resolvePeriodWindows(
        '7d',
        undefined,
        undefined,
        fixedNow,
      );

      expect(periodType).toBe('7d');
      expect(current.endDate.toISOString()).toBe('2026-11-21T12:00:00.000Z');
      expect(current.startDate.toISOString()).toBe('2026-11-14T12:00:00.000Z');
      expect(previous.endDate.toISOString()).toBe('2026-11-14T12:00:00.000Z');
      expect(previous.startDate.toISOString()).toBe('2026-11-07T12:00:00.000Z');
    });

    it('resolves 30d preset correctly', () => {
      const { current, previous, periodType } = resolvePeriodWindows(
        '30d',
        undefined,
        undefined,
        fixedNow,
      );

      expect(periodType).toBe('30d');
      expect(current.endDate.toISOString()).toBe('2026-11-21T12:00:00.000Z');
      expect(current.startDate.toISOString()).toBe('2026-10-22T12:00:00.000Z');
      expect(previous.endDate.toISOString()).toBe('2026-10-22T12:00:00.000Z');
      expect(previous.startDate.toISOString()).toBe('2026-09-22T12:00:00.000Z');
    });

    it('resolves today preset correctly', () => {
      const { current, previous, periodType } = resolvePeriodWindows(
        'today',
        undefined,
        undefined,
        fixedNow,
      );

      expect(periodType).toBe('today');
      expect(current.endDate.toISOString()).toBe('2026-11-21T12:00:00.000Z');
      expect(current.startDate.toISOString()).toBe('2026-11-20T12:00:00.000Z');
      expect(previous.endDate.toISOString()).toBe('2026-11-20T12:00:00.000Z');
      expect(previous.startDate.toISOString()).toBe('2026-11-19T12:00:00.000Z');
    });

    it('resolves month preset correctly', () => {
      const { current, previous, periodType } = resolvePeriodWindows(
        'month',
        undefined,
        undefined,
        fixedNow,
      );

      expect(periodType).toBe('month');
      expect(current.endDate.toISOString()).toBe('2026-11-21T12:00:00.000Z');
      // Starts on 1st of November
      expect(current.startDate.toISOString()).toBe(new Date(2026, 10, 1).toISOString());
      expect(previous.endDate.toISOString()).toBe(current.startDate.toISOString());
    });

    it('resolves custom date window correctly', () => {
      const start = '2026-10-01T00:00:00.000Z';
      const end = '2026-10-11T00:00:00.000Z'; // 10 days
      const { current, previous, periodType } = resolvePeriodWindows(
        'custom',
        start,
        end,
        fixedNow,
      );

      expect(periodType).toBe('custom');
      expect(current.startDate.toISOString()).toBe(start);
      expect(current.endDate.toISOString()).toBe(end);
      expect(previous.endDate.toISOString()).toBe(start);
      expect(previous.startDate.toISOString()).toBe('2026-09-21T00:00:00.000Z'); // 10 days prior
    });

    it('throws error when custom period lacks startDate', () => {
      expect(() => resolvePeriodWindows('custom')).toThrow(
        'startDate is required when period is custom',
      );
    });
  });

  describe('getOverviewKpis', () => {
    it('aggregates transaction and customer metrics into comparisons', async () => {
      const mockRepo: Partial<AnalyticsRepository> = {
        getTransactionStats: vi.fn().mockImplementation((_bizId, window) => {
          if (window.startDate.toISOString().includes('2026-11-14')) {
            // Current period
            return Promise.resolve({
              stampsIssued: 150,
              stampsVoided: 10,
              redemptions: 25,
              visits: 120,
            });
          }
          // Previous period
          return Promise.resolve({
            stampsIssued: 110,
            stampsVoided: 10,
            redemptions: 20,
            visits: 100,
          });
        }),
        getCustomerStats: vi.fn().mockImplementation((_bizId, window) => {
          if (window.startDate.toISOString().includes('2026-11-14')) {
            // Current period
            return Promise.resolve({
              totalCustomers: 250,
              newCustomers: 30,
            });
          }
          // Previous period
          return Promise.resolve({
            totalCustomers: 220,
            newCustomers: 20,
          });
        }),
      };

      const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
      const result = await service.getOverviewKpis({
        businessId: 'biz_123',
        period: '7d',
        referenceDate: new Date('2026-11-21T12:00:00.000Z'),
      });

      expect(result.period.type).toBe('7d');
      expect(result.period.current.startDate).toBe('2026-11-14T12:00:00.000Z');
      expect(result.period.current.endDate).toBe('2026-11-21T12:00:00.000Z');

      // Customers
      expect(result.metrics.customers.current).toBe(250);
      expect(result.metrics.customers.previous).toBe(220);
      expect(result.metrics.customers.changePercentage).toBe(13.64);

      // New Customers
      expect(result.metrics.newCustomers.current).toBe(30);
      expect(result.metrics.newCustomers.previous).toBe(20);
      expect(result.metrics.newCustomers.changePercentage).toBe(50);

      // Visits
      expect(result.metrics.visits.current).toBe(120);
      expect(result.metrics.visits.previous).toBe(100);
      expect(result.metrics.visits.changePercentage).toBe(20);

      // Stamps (net: 150-10=140 vs 110-10=100)
      expect(result.metrics.stamps.current).toBe(140);
      expect(result.metrics.stamps.previous).toBe(100);
      expect(result.metrics.stamps.changePercentage).toBe(40);

      // Redemptions
      expect(result.metrics.redemptions.current).toBe(25);
      expect(result.metrics.redemptions.previous).toBe(20);
      expect(result.metrics.redemptions.changePercentage).toBe(25);
    });

    it('passes branch filters correctly to the repository', async () => {
      const getTransactionStats = vi.fn().mockResolvedValue({
        stampsIssued: 0,
        stampsVoided: 0,
        redemptions: 0,
        visits: 0,
      });
      const getCustomerStats = vi.fn().mockResolvedValue({
        totalCustomers: 0,
        newCustomers: 0,
      });

      const mockRepo = { getTransactionStats, getCustomerStats } as unknown as AnalyticsRepository;
      const service = new AnalyticsService({ repo: mockRepo });

      await service.getOverviewKpis({
        businessId: 'biz_123',
        branchId: 'branch_a',
      });

      expect(getTransactionStats).toHaveBeenCalledWith('biz_123', expect.anything(), ['branch_a']);
      expect(getCustomerStats).toHaveBeenCalledWith('biz_123', expect.anything(), ['branch_a']);
    });
  });
});
