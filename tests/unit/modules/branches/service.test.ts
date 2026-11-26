import { describe, it, expect, vi } from 'vitest';
import { BranchesService } from '@/modules/branches/service.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  BadRequestError,
} from '@/platform/errors.js';
import type { Branch } from '@/db/schema/branches.js';
import type { BranchesRepository } from '@/modules/branches/repository.js';
import type { BranchPlanLimitChecker } from '@/modules/branches/limits.js';
import type { TenantContext } from '@/platform/tenant-context.js';

describe('BranchesService', () => {
  const mockOwnerContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: ['brn_main_1', 'brn_dokki_2'],
  };

  const mockManagerContext: TenantContext = {
    userId: 'usr_mgr_1',
    businessId: 'biz_cafe_1',
    role: 'manager',
    branchIds: ['brn_dokki_2'],
  };

  const mockBranch1: Branch = {
    id: 'brn_main_1',
    businessId: 'biz_cafe_1',
    name: 'الفرع الرئيسي',
    slug: 'main',
    address: '10 Al-Tahrir, Cairo',
    phone: '+201011112222',
    isActive: true,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const mockBranch2: Branch = {
    id: 'brn_dokki_2',
    businessId: 'biz_cafe_1',
    name: 'فرع الدقي',
    slug: 'dokki',
    address: '15 Mossadak, Giza',
    phone: '+201033334444',
    isActive: true,
    createdAt: new Date('2026-11-19T01:00:00.000Z'),
    updatedAt: new Date('2026-11-19T01:00:00.000Z'),
  };

  describe('listBranches', () => {
    it('returns all branches paginated for shop owner', async () => {
      const mockRepo = {
        list: vi.fn().mockResolvedValue({ items: [mockBranch1, mockBranch2], total: 2 }),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.listBranches({ page: 1, limit: 20 });

      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        branchIds: undefined,
        isActive: undefined,
        page: 1,
        limit: 20,
      });
      expect(result.data).toHaveLength(2);
      expect(result.meta).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    });

    it('filters branches by assigned branchIds for manager', async () => {
      const mockRepo = {
        list: vi.fn().mockResolvedValue({ items: [mockBranch2], total: 1 }),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      const result = await service.listBranches({ page: 1, limit: 20 });

      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        branchIds: ['brn_dokki_2'],
        isActive: undefined,
        page: 1,
        limit: 20,
      });
      expect(result.data).toHaveLength(1);
    });

    it('returns empty list without db query when manager has no assigned branches', async () => {
      const mockRepo = {
        list: vi.fn(),
      } as unknown as BranchesRepository;

      const managerWithoutBranches: TenantContext = {
        ...mockManagerContext,
        branchIds: [],
      };

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => managerWithoutBranches,
      });

      const result = await service.listBranches({ page: 1, limit: 20 });

      expect(mockRepo.list).not.toHaveBeenCalled();
      expect(result.data).toHaveLength(0);
      expect(result.meta.total).toBe(0);
    });
  });

  describe('getBranch', () => {
    it('returns branch for owner', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockBranch1),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.getBranch('brn_main_1');
      expect(result).toEqual(mockBranch1);
    });

    it('allows manager to access their assigned branch', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockBranch2),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      const result = await service.getBranch('brn_dokki_2');
      expect(result).toEqual(mockBranch2);
    });

    it('denies manager access to branch outside assigned scope with ForbiddenError', async () => {
      const mockRepo = {
        findById: vi.fn(),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(service.getBranch('brn_main_1')).rejects.toThrow(ForbiddenError);
      expect(mockRepo.findById).not.toHaveBeenCalled();
    });

    it('throws NotFoundError when branch does not exist in tenant', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(null),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.getBranch('brn_missing')).rejects.toThrow(NotFoundError);
    });
  });

  describe('createBranch', () => {
    it('invokes plan limits hook and creates branch with normalized slug', async () => {
      const mockRepo = {
        findBySlug: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BranchesRepository;

      const mockLimitChecker: BranchPlanLimitChecker = {
        checkBranchLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new BranchesService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
        idGenerator: () => 'brn_gen_123',
      });

      const result = await service.createBranch({
        name: 'فرع مدينة نصر',
        slug: 'Nasr-City',
        address: 'Abbas El-Akkad, Cairo',
        phone: '+201099998888',
      });

      expect(mockLimitChecker.checkBranchLimit).toHaveBeenCalledWith('biz_cafe_1');
      expect(mockRepo.create).toHaveBeenCalledWith({
        id: 'brn_gen_123',
        businessId: 'biz_cafe_1',
        name: 'فرع مدينة نصر',
        slug: 'nasr-city',
        address: 'Abbas El-Akkad, Cairo',
        phone: '+201099998888',
        isActive: true,
      });
      expect(result.id).toBe('brn_gen_123');
    });

    it('auto-generates unique slug when slug is not provided', async () => {
      const mockRepo = {
        findBySlug: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BranchesRepository;

      const mockLimitChecker: BranchPlanLimitChecker = {
        checkBranchLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new BranchesService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
        idGenerator: () => 'brn_gen_456',
      });

      const result = await service.createBranch({
        name: 'Maadi Branch',
      });

      expect(result.slug).toBe('maadi-branch');
      expect(result.isActive).toBe(true);
    });

    it('throws ConflictError when specified slug already exists in shop', async () => {
      const mockRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockBranch1),
        create: vi.fn(),
      } as unknown as BranchesRepository;

      const mockLimitChecker: BranchPlanLimitChecker = {
        checkBranchLimit: vi.fn().mockResolvedValue(undefined),
      };

      const service = new BranchesService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(
        service.createBranch({
          name: 'Main 2',
          slug: 'main',
        }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('updateBranch & deactivateBranch', () => {
    it('updates branch fields and allows reactivation', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockBranch1),
        findBySlug: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ ...mockBranch1, name: 'Updated Main' }),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.updateBranch('brn_main_1', {
        name: 'Updated Main',
      });

      expect(result.name).toBe('Updated Main');
    });

    it('blocks deactivating branch when only 1 active branch remains', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockBranch1),
        countActive: vi.fn().mockResolvedValue(1),
        update: vi.fn(),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.deactivateBranch('brn_main_1')).rejects.toThrow(BadRequestError);

      expect(mockRepo.update).not.toHaveBeenCalled();
    });

    it('successfully deactivates branch when multiple active branches exist', async () => {
      const deactivatedBranch = { ...mockBranch2, isActive: false };
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockBranch2),
        countActive: vi.fn().mockResolvedValue(2),
        update: vi.fn().mockResolvedValue(deactivatedBranch),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.deactivateBranch('brn_dokki_2');
      expect(result.isActive).toBe(false);
    });

    it('blocks manager from updating branch outside assigned scope', async () => {
      const mockRepo = {
        findById: vi.fn(),
        update: vi.fn(),
      } as unknown as BranchesRepository;

      const service = new BranchesService({
        repository: mockRepo,
        getTenantContext: () => mockManagerContext,
      });

      await expect(
        service.updateBranch('brn_main_1', { name: 'Unauthorized Change' }),
      ).rejects.toThrow(ForbiddenError);
    });
  });
});
