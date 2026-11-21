import { describe, it, expect, vi } from 'vitest';
import { AnalyticsService } from '@/modules/analytics/service.js';
import type { AnalyticsRepository } from '@/modules/analytics/repository.js';
import type { InactiveCustomerItem } from '@/modules/analytics/types.js';

describe('Inactive & Near-Reward Customers Service Unit Tests', () => {
  const mockCustomer1: InactiveCustomerItem = {
    customerId: 'cst_1',
    name: 'Ahmed Tarek',
    phone: '+201011112222',
    marketingConsent: true,
    cardId: 'crd_1',
    programId: 'prg_1',
    programName: 'Coffee Stamp Card',
    stamps: 8,
    stampsRequired: 10,
    stampsToReward: 2,
    rewardsAvailable: 0,
    lastVisitAt: '2026-10-10T12:00:00.000Z',
    daysInactive: 42,
  };

  const mockCustomer2: InactiveCustomerItem = {
    customerId: 'cst_2',
    name: 'Sara Nour',
    phone: '+201033334444',
    marketingConsent: false,
    cardId: 'crd_2',
    programId: 'prg_1',
    programName: 'Coffee Stamp Card',
    stamps: 9,
    stampsRequired: 10,
    stampsToReward: 1,
    rewardsAvailable: 1,
    lastVisitAt: '2026-10-01T12:00:00.000Z',
    daysInactive: 51,
  };

  it('retrieves inactive customers with default parameters', async () => {
    const mockRepo: Partial<AnalyticsRepository> = {
      getInactiveCustomers: vi.fn().mockResolvedValue({
        items: [mockCustomer1, mockCustomer2],
        total: 2,
      }),
    };

    const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
    const result = await service.getInactiveCustomers({
      businessId: 'biz_1',
    });

    expect(result.total).toBe(2);
    expect(result.items).toHaveLength(2);
    expect(result.items[0].name).toBe('Ahmed Tarek');
    expect(mockRepo.getInactiveCustomers).toHaveBeenCalledWith(
      'biz_1',
      expect.objectContaining({
        inactiveDays: 30,
        page: 1,
        limit: 20,
        sortBy: 'lastVisitAt',
        sortOrder: 'asc',
      }),
      undefined,
      expect.any(Date),
    );
  });

  it('passes stampsToReward near-reward filter to repository', async () => {
    const mockRepo: Partial<AnalyticsRepository> = {
      getInactiveCustomers: vi.fn().mockResolvedValue({
        items: [mockCustomer2],
        total: 1,
      }),
    };

    const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
    const result = await service.getInactiveCustomers({
      businessId: 'biz_1',
      inactiveDays: 45,
      stampsToReward: 1,
    });

    expect(result.total).toBe(1);
    expect(result.items[0].customerId).toBe('cst_2');
    expect(mockRepo.getInactiveCustomers).toHaveBeenCalledWith(
      'biz_1',
      expect.objectContaining({
        inactiveDays: 45,
        stampsToReward: 1,
      }),
      undefined,
      expect.any(Date),
    );
  });

  it('forwards branch filtering correctly to the repository', async () => {
    const mockRepo: Partial<AnalyticsRepository> = {
      getInactiveCustomers: vi.fn().mockResolvedValue({
        items: [],
        total: 0,
      }),
    };

    const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
    await service.getInactiveCustomers({
      businessId: 'biz_1',
      branchId: 'br_alex_1',
      allowedBranchIds: ['br_alex_1', 'br_cairo_1'],
    });

    // When branchId is specified, branchFilter becomes ['br_alex_1']
    expect(mockRepo.getInactiveCustomers).toHaveBeenCalledWith(
      'biz_1',
      expect.anything(),
      ['br_alex_1'],
      expect.any(Date),
    );
  });

  it('uses allowedBranchIds when branchId is omitted by a manager', async () => {
    const mockRepo: Partial<AnalyticsRepository> = {
      getInactiveCustomers: vi.fn().mockResolvedValue({
        items: [],
        total: 0,
      }),
    };

    const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
    await service.getInactiveCustomers({
      businessId: 'biz_1',
      allowedBranchIds: ['br_cairo_1'],
    });

    expect(mockRepo.getInactiveCustomers).toHaveBeenCalledWith(
      'biz_1',
      expect.anything(),
      ['br_cairo_1'],
      expect.any(Date),
    );
  });

  it('respects sorting and pagination overrides', async () => {
    const mockRepo: Partial<AnalyticsRepository> = {
      getInactiveCustomers: vi.fn().mockResolvedValue({
        items: [mockCustomer2],
        total: 15,
      }),
    };

    const service = new AnalyticsService({ repo: mockRepo as AnalyticsRepository });
    await service.getInactiveCustomers({
      businessId: 'biz_1',
      page: 2,
      limit: 10,
      sortBy: 'stamps',
      sortOrder: 'desc',
    });

    expect(mockRepo.getInactiveCustomers).toHaveBeenCalledWith(
      'biz_1',
      expect.objectContaining({
        page: 2,
        limit: 10,
        sortBy: 'stamps',
        sortOrder: 'desc',
      }),
      undefined,
      expect.any(Date),
    );
  });
});
