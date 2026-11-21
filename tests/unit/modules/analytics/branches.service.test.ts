import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnalyticsService } from '@/modules/analytics/service.js';
import type { AnalyticsRepository } from '@/modules/analytics/repository.js';
import type { Redis } from 'ioredis';
import type { BranchPerformanceItem } from '@/modules/analytics/types.js';

describe('AnalyticsService - getBranchComparison', () => {
  let mockRepo: AnalyticsRepository;
  let mockRedis: Redis;
  let service: AnalyticsService;

  const mockBranchesData: BranchPerformanceItem[] = [
    {
      branchId: 'br_main',
      name: 'Downtown Main',
      address: '10 Tahrir Square',
      isActive: true,
      customers: 85,
      visits: 210,
      stampsIssued: 300,
      stampsVoided: 5,
      netStamps: 295,
      redemptions: 18,
    },
    {
      branchId: 'br_mall',
      name: 'Mall Branch',
      address: 'Mall of Egypt, Unit 4',
      isActive: true,
      customers: 0,
      visits: 0,
      stampsIssued: 0,
      stampsVoided: 0,
      netStamps: 0,
      redemptions: 0,
    },
  ];

  beforeEach(() => {
    mockRepo = {
      getBranchComparisonData: vi.fn().mockResolvedValue(mockBranchesData),
    } as unknown as AnalyticsRepository;

    mockRedis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    } as unknown as Redis;

    service = new AnalyticsService({ repo: mockRepo, redisClient: mockRedis });
  });

  it('aggregates branch performance metrics including inactive or zero-activity branches', async () => {
    const fixedNow = new Date('2026-11-21T12:00:00.000Z');

    const result = await service.getBranchComparison({
      businessId: 'biz_cafe_1',
      period: '30d',
      referenceDate: fixedNow,
    });

    expect(result.period.type).toBe('30d');
    expect(result.branches).toHaveLength(2);
    expect(result.branches[0]).toEqual(mockBranchesData[0]);
    expect(result.branches[1]).toEqual(mockBranchesData[1]);
    expect(mockRepo.getBranchComparisonData).toHaveBeenCalledTimes(1);
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
  });

  it('returns cached response immediately on cache hit without querying repo', async () => {
    const cachedResponse = {
      period: {
        type: '30d',
        startDate: '2026-10-22T12:00:00.000Z',
        endDate: '2026-11-21T12:00:00.000Z',
      },
      branches: mockBranchesData,
    };

    vi.mocked(mockRedis.get).mockResolvedValue(JSON.stringify(cachedResponse));

    const result = await service.getBranchComparison({
      businessId: 'biz_cafe_1',
      period: '30d',
    });

    expect(result).toEqual(cachedResponse);
    expect(mockRepo.getBranchComparisonData).not.toHaveBeenCalled();
  });

  it('bypasses cache when bypassCache option is true', async () => {
    const cachedResponse = {
      period: {
        type: '30d',
        startDate: '2026-10-22T12:00:00.000Z',
        endDate: '2026-11-21T12:00:00.000Z',
      },
      branches: mockBranchesData,
    };

    vi.mocked(mockRedis.get).mockResolvedValue(JSON.stringify(cachedResponse));

    const result = await service.getBranchComparison({
      businessId: 'biz_cafe_1',
      period: '30d',
      bypassCache: true,
    });

    expect(result.branches).toEqual(mockBranchesData);
    expect(mockRepo.getBranchComparisonData).toHaveBeenCalledTimes(1);
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('supports custom date range queries', async () => {
    await service.getBranchComparison({
      businessId: 'biz_cafe_1',
      period: 'custom',
      startDate: '2026-05-01T00:00:00.000Z',
      endDate: '2026-05-15T23:59:59.999Z',
      bypassCache: true,
    });

    expect(mockRepo.getBranchComparisonData).toHaveBeenCalledWith(
      'biz_cafe_1',
      expect.objectContaining({
        startDate: new Date('2026-05-01T00:00:00.000Z'),
        endDate: new Date('2026-05-15T23:59:59.999Z'),
      }),
    );
  });
});
