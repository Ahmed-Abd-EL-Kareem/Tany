import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnalyticsService } from '@/modules/analytics/service.js';
import type { AnalyticsRepository } from '@/modules/analytics/repository.js';

describe('AnalyticsService - getRewardStatistics', () => {
  let mockRepo: AnalyticsRepository;
  let service: AnalyticsService;

  const mockPrograms = [
    { id: 'prg_coffee', name: 'Coffee Stamp Card' },
    { id: 'prg_pastry', name: 'Pastry Loyalty' },
  ];

  beforeEach(() => {
    mockRepo = {
      getRewardStatisticsData: vi.fn().mockResolvedValue({
        programs: mockPrograms,
        txStats: new Map([
          ['prg_coffee', { rewardsIssued: 20, rewardsRedeemed: 15, visits: 60 }],
          ['prg_pastry', { rewardsIssued: 10, rewardsRedeemed: 5, visits: 40 }],
        ]),
        outstandingStats: new Map([
          ['prg_coffee', 8],
          ['prg_pastry', 3],
        ]),
      }),
    } as unknown as AnalyticsRepository;

    service = new AnalyticsService({ repo: mockRepo });
  });

  it('correctly aggregates reward statistics and computes rates and averages', async () => {
    const fixedNow = new Date('2026-11-21T12:00:00.000Z');

    const result = await service.getRewardStatistics({
      businessId: 'biz_cafe_1',
      period: '30d',
      referenceDate: fixedNow,
    });

    expect(result.period.type).toBe('30d');
    expect(result.summary).toEqual({
      rewardsIssued: 30,
      rewardsRedeemed: 20,
      rewardsOutstanding: 11,
      redemptionRate: 66.7, // (20 / 30) * 100 = 66.666... -> 66.7
      averageVisitsToReward: 3.3, // (100 / 30) = 3.333... -> 3.3
    });

    expect(result.byProgram).toHaveLength(2);
    expect(result.byProgram[0]).toEqual({
      programId: 'prg_coffee',
      programName: 'Coffee Stamp Card',
      rewardsIssued: 20,
      rewardsRedeemed: 15,
      rewardsOutstanding: 8,
      averageVisitsToReward: 3.0, // 60 / 20 = 3.0
    });
    expect(result.byProgram[1]).toEqual({
      programId: 'prg_pastry',
      programName: 'Pastry Loyalty',
      rewardsIssued: 10,
      rewardsRedeemed: 5,
      rewardsOutstanding: 3,
      averageVisitsToReward: 4.0, // 40 / 10 = 4.0
    });
  });

  it('safely handles zero rewards issued without division by zero', async () => {
    mockRepo.getRewardStatisticsData = vi.fn().mockResolvedValue({
      programs: [{ id: 'prg_empty', name: 'New Card' }],
      txStats: new Map([
        ['prg_empty', { rewardsIssued: 0, rewardsRedeemed: 0, visits: 15 }],
      ]),
      outstandingStats: new Map([
        ['prg_empty', 0],
      ]),
    });

    const result = await service.getRewardStatistics({
      businessId: 'biz_cafe_1',
      period: '7d',
    });

    expect(result.summary.rewardsIssued).toBe(0);
    expect(result.summary.redemptionRate).toBe(0);
    expect(result.summary.averageVisitsToReward).toBe(0);
    expect(result.byProgram[0].averageVisitsToReward).toBe(0);
  });

  it('applies branchId filter when provided', async () => {
    await service.getRewardStatistics({
      businessId: 'biz_cafe_1',
      branchId: 'br_branch_1',
    });

    expect(mockRepo.getRewardStatisticsData).toHaveBeenCalledWith(
      'biz_cafe_1',
      expect.anything(),
      ['br_branch_1'],
    );
  });

  it('applies allowedBranchIds when branchId is omitted by manager', async () => {
    await service.getRewardStatistics({
      businessId: 'biz_cafe_1',
      allowedBranchIds: ['br_branch_1', 'br_branch_2'],
    });

    expect(mockRepo.getRewardStatisticsData).toHaveBeenCalledWith(
      'biz_cafe_1',
      expect.anything(),
      ['br_branch_1', 'br_branch_2'],
    );
  });

  it('supports custom date range query', async () => {
    await service.getRewardStatistics({
      businessId: 'biz_cafe_1',
      period: 'custom',
      startDate: '2026-05-01T00:00:00.000Z',
      endDate: '2026-05-15T23:59:59.999Z',
    });

    expect(mockRepo.getRewardStatisticsData).toHaveBeenCalledWith(
      'biz_cafe_1',
      expect.objectContaining({
        startDate: new Date('2026-05-01T00:00:00.000Z'),
        endDate: new Date('2026-05-15T23:59:59.999Z'),
      }),
      undefined,
    );
  });
});
