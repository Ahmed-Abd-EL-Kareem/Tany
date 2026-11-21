import { describe, it, expect, vi } from 'vitest';
import {
  formatDateInTimezone,
  generateDayBuckets,
  generateWeekBuckets,
  AnalyticsService,
} from '@/modules/analytics/service.js';
import type { AnalyticsRepository } from '@/modules/analytics/repository.js';

describe('Visits Over Time Service Unit Tests', () => {
  describe('formatDateInTimezone', () => {
    it('formats UTC dates into target timezone correctly', () => {
      // 23:30 UTC on Nov 20 is 01:30 on Nov 21 in Africa/Cairo (UTC+2)
      const dateNearMidnightUtc = new Date('2026-11-20T23:30:00.000Z');
      expect(formatDateInTimezone(dateNearMidnightUtc, 'Africa/Cairo')).toBe('2026-11-21');

      // 21:30 UTC on Nov 20 is 23:30 on Nov 20 in Africa/Cairo (UTC+2)
      const dateBeforeMidnightCairo = new Date('2026-11-20T21:30:00.000Z');
      expect(formatDateInTimezone(dateBeforeMidnightCairo, 'Africa/Cairo')).toBe('2026-11-20');
    });
  });

  describe('generateDayBuckets', () => {
    it('generates continuous day strings across a date range', () => {
      const start = new Date('2026-11-01T00:00:00.000Z');
      const end = new Date('2026-11-05T00:00:00.000Z');
      const buckets = generateDayBuckets(start, end, 'UTC');

      expect(buckets).toEqual([
        '2026-11-01',
        '2026-11-02',
        '2026-11-03',
        '2026-11-04',
        '2026-11-05',
      ]);
    });

    it('handles month transitions smoothly', () => {
      const start = new Date('2026-10-30T00:00:00.000Z');
      const end = new Date('2026-11-02T00:00:00.000Z');
      const buckets = generateDayBuckets(start, end, 'UTC');

      expect(buckets).toEqual([
        '2026-10-30',
        '2026-10-31',
        '2026-11-01',
        '2026-11-02',
      ]);
    });
  });

  describe('generateWeekBuckets', () => {
    it('generates distinct Monday-aligned week bucket strings', () => {
      // Nov 03, 2026 is Tuesday (Monday is Nov 02)
      // Nov 11, 2026 is Wednesday (Monday is Nov 09)
      const start = new Date('2026-11-03T00:00:00.000Z');
      const end = new Date('2026-11-11T00:00:00.000Z');
      const buckets = generateWeekBuckets(start, end, 'UTC');

      expect(buckets).toEqual(['2026-11-02', '2026-11-09']);
    });
  });

  describe('getVisitsOverTime', () => {
    it('pads missing date ranges with zero-visit buckets', async () => {
      const mockRepo: Partial<AnalyticsRepository> = {
        getVisitsTimeSeries: vi.fn().mockResolvedValue([]),
      };

      const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
      const result = await service.getVisitsOverTime({
        businessId: 'biz_1',
        period: 'custom',
        startDate: '2026-11-01T00:00:00.000Z',
        endDate: '2026-11-03T00:00:00.000Z',
        interval: 'day',
        timezone: 'UTC',
      });

      expect(result.totalVisits).toBe(0);
      expect(result.buckets).toHaveLength(3);
      expect(result.buckets[0]).toEqual({
        date: '2026-11-01',
        visits: 0,
        stamps: 0,
        redemptions: 0,
      });
      expect(result.buckets[1]).toEqual({
        date: '2026-11-02',
        visits: 0,
        stamps: 0,
        redemptions: 0,
      });
      expect(result.buckets[2]).toEqual({
        date: '2026-11-03',
        visits: 0,
        stamps: 0,
        redemptions: 0,
      });
    });

    it('merges database aggregation rows into the continuous date sequence', async () => {
      const mockRepo: Partial<AnalyticsRepository> = {
        getVisitsTimeSeries: vi.fn().mockResolvedValue([
          { bucketDate: '2026-11-02', visits: 15, stamps: 20, redemptions: 3 },
        ]),
      };

      const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
      const result = await service.getVisitsOverTime({
        businessId: 'biz_1',
        period: 'custom',
        startDate: '2026-11-01T00:00:00.000Z',
        endDate: '2026-11-03T00:00:00.000Z',
        interval: 'day',
        timezone: 'UTC',
      });

      expect(result.totalVisits).toBe(15);
      expect(result.buckets).toEqual([
        { date: '2026-11-01', visits: 0, stamps: 0, redemptions: 0 },
        { date: '2026-11-02', visits: 15, stamps: 20, redemptions: 3 },
        { date: '2026-11-03', visits: 0, stamps: 0, redemptions: 0 },
      ]);
    });

    it('supports weekly bucketing interval', async () => {
      const mockRepo: Partial<AnalyticsRepository> = {
        getVisitsTimeSeries: vi.fn().mockResolvedValue([
          { bucketDate: '2026-11-02', visits: 50, stamps: 60, redemptions: 10 },
          { bucketDate: '2026-11-09', visits: 40, stamps: 45, redemptions: 5 },
        ]),
      };

      const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
      const result = await service.getVisitsOverTime({
        businessId: 'biz_1',
        period: 'custom',
        startDate: '2026-11-02T00:00:00.000Z',
        endDate: '2026-11-15T00:00:00.000Z',
        interval: 'week',
        timezone: 'UTC',
      });

      expect(result.interval).toBe('week');
      expect(result.totalVisits).toBe(90);
      expect(result.buckets).toHaveLength(2);
      expect(result.buckets[0].date).toBe('2026-11-02');
      expect(result.buckets[1].date).toBe('2026-11-09');
    });

    it('passes branch filters correctly to the repository', async () => {
      const getVisitsTimeSeries = vi.fn().mockResolvedValue([]);
      const mockRepo = { getVisitsTimeSeries } as unknown as AnalyticsRepository;
      const service = new AnalyticsService({ repo: mockRepo });

      await service.getVisitsOverTime({
        businessId: 'biz_1',
        branchId: 'br_alex_1',
      });

      expect(getVisitsTimeSeries).toHaveBeenCalledWith(
        'biz_1',
        expect.anything(),
        'day',
        'Africa/Cairo',
        ['br_alex_1'],
      );
    });
  });
});
