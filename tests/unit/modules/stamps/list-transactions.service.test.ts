import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StampsService } from '@/modules/stamps/service.js';
import { ForbiddenError, BadRequestError } from '@/platform/errors.js';
import type { StampsRepository } from '@/modules/stamps/repository.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { Transaction } from '@/db/schema/transactions.js';

describe('List Transactions Service (Step 4.6)', () => {
  const businessId = 'biz_cafe_1';
  const branchId1 = 'brn_main_1';
  const branchId2 = 'brn_mall_2';

  const managerTenant: TenantContext = {
    userId: 'usr_mgr_1',
    businessId,
    role: 'manager',
    branchIds: [branchId1],
  };

  const ownerTenant: TenantContext = {
    userId: 'usr_owner_1',
    businessId,
    role: 'owner',
    branchIds: [],
  };

  const employeeTenant: TenantContext = {
    userId: 'usr_emp_1',
    businessId,
    role: 'employee',
    branchIds: [branchId1],
  };

  const mockTransactions: Transaction[] = [
    {
      id: 'tx_1',
      businessId,
      branchId: branchId1,
      cardId: 'crd_1',
      staffId: 'usr_emp_1',
      type: 'stamp',
      qty: 2,
      idempotencyKey: 'idem_12345678',
      metadata: { stampsAdded: 2 },
      createdAt: new Date('2026-11-19T10:00:00Z'),
    },
    {
      id: 'tx_2',
      businessId,
      branchId: branchId1,
      cardId: 'crd_2',
      staffId: 'usr_emp_1',
      type: 'redeem',
      qty: 1,
      idempotencyKey: 'idem_87654321',
      metadata: { rewardsRedeemed: 1 },
      createdAt: new Date('2026-11-19T11:00:00Z'),
    },
  ];

  let mockRepository: StampsRepository;
  let service: StampsService;

  beforeEach(() => {
    mockRepository = {
      listTransactions: vi.fn().mockResolvedValue({
        data: mockTransactions,
        total: 2,
      }),
    } as unknown as StampsRepository;

    service = new StampsService({
      repository: mockRepository,
    });
  });

  it('rejects employee with 403 Forbidden', async () => {
    await expect(
      service.listTransactions(employeeTenant, { page: 1, limit: 20 }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('allows owner to list all transactions across all branches', async () => {
    const result = await service.listTransactions(ownerTenant, { page: 1, limit: 20 });

    expect(result.data).toHaveLength(2);
    expect(result.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });

    expect(mockRepository.listTransactions).toHaveBeenCalledWith({
      businessId,
      branchIds: undefined,
      staffId: undefined,
      cardId: undefined,
      type: undefined,
      startDate: undefined,
      endDate: undefined,
      page: 1,
      limit: 20,
    });
  });

  it('allows owner to filter by any branchId', async () => {
    await service.listTransactions(ownerTenant, {
      page: 1,
      limit: 10,
      branchId: branchId2,
    });

    expect(mockRepository.listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        branchIds: [branchId2],
      }),
    );
  });

  it('restricts manager to assigned branches when no branchId filter is passed', async () => {
    await service.listTransactions(managerTenant, { page: 1, limit: 20 });

    expect(mockRepository.listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        branchIds: [branchId1],
      }),
    );
  });

  it('allows manager to filter by an authorized branch', async () => {
    await service.listTransactions(managerTenant, {
      page: 1,
      limit: 20,
      branchId: branchId1,
    });

    expect(mockRepository.listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        branchIds: [branchId1],
      }),
    );
  });

  it('rejects manager when filtering by an unauthorized branch with 403 Forbidden', async () => {
    await expect(
      service.listTransactions(managerTenant, {
        page: 1,
        limit: 20,
        branchId: branchId2,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('returns empty result immediately if manager has no assigned branches', async () => {
    const managerNoBranches: TenantContext = {
      userId: 'usr_mgr_2',
      businessId,
      role: 'manager',
      branchIds: [],
    };

    const result = await service.listTransactions(managerNoBranches, { page: 1, limit: 20 });

    expect(result.data).toEqual([]);
    expect(result.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
    });
    expect(mockRepository.listTransactions).not.toHaveBeenCalled();
  });

  it('filters by staffId, cardId, type, and valid dates', async () => {
    await service.listTransactions(ownerTenant, {
      page: 2,
      limit: 10,
      staffId: 'usr_emp_1',
      cardId: 'crd_1',
      type: 'stamp',
      startDate: '2026-11-01T00:00:00Z',
      endDate: '2026-11-30T23:59:59Z',
    });

    expect(mockRepository.listTransactions).toHaveBeenCalledWith({
      businessId,
      branchIds: undefined,
      staffId: 'usr_emp_1',
      cardId: 'crd_1',
      type: 'stamp',
      startDate: new Date('2026-11-01T00:00:00Z'),
      endDate: new Date('2026-11-30T23:59:59Z'),
      page: 2,
      limit: 10,
    });
  });

  it('throws BadRequestError on invalid date format', async () => {
    await expect(
      service.listTransactions(ownerTenant, {
        page: 1,
        limit: 20,
        startDate: 'not-a-valid-date',
      }),
    ).rejects.toThrow(BadRequestError);
  });

  it('calculates totalPages accurately with non-zero remainder', async () => {
    vi.mocked(mockRepository.listTransactions).mockResolvedValueOnce({
      data: mockTransactions,
      total: 25,
    });

    const result = await service.listTransactions(ownerTenant, { page: 1, limit: 10 });
    expect(result.pagination.totalPages).toBe(3);
    expect(result.pagination.total).toBe(25);
  });
});
