import { describe, it, expect, vi } from 'vitest';
import { BrandService } from '@/modules/brand/service.js';
import { BadRequestError } from '@/platform/errors.js';
import type { BrandRepository } from '@/modules/brand/repository.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { TypedEventBus } from '@/platform/events.js';

describe('BrandService', () => {
  const mockTenantContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: ['brn_1'],
  };

  const mockBrand: BusinessBrand = {
    id: 'brd_1',
    businessId: 'biz_cafe_1',
    primaryColor: '#18181B',
    secondaryColor: '#71717A',
    accentColor: '#0284C7',
    backgroundColor: '#FFFFFF',
    textColor: '#09090B',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: null,
    logoDarkUrl: null,
    faviconUrl: null,
    themeTokens: {
      primary: '#18181B',
      primaryForeground: '#FFFFFF',
    },
    version: 1,
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  describe('getBrand', () => {
    it('returns existing brand from repository', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandRepository;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
      });

      const result = await service.getBrand();

      expect(mockRepo.findByBusinessId).toHaveBeenCalledWith('biz_cafe_1');
      expect(result).toEqual(mockBrand);
    });

    it('returns default brand template with derived theme tokens when no brand exists yet', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(null),
      } as unknown as BrandRepository;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
      });

      const result = await service.getBrand();

      expect(result.businessId).toBe('biz_cafe_1');
      expect(result.primaryColor).toBe('#18181B');
      expect(result.backgroundColor).toBe('#FFFFFF');
      expect(result.textColor).toBe('#09090B');
      expect(result.fontKey).toBe('cairo');
      expect(result.version).toBe(1);
      expect(result.themeTokens.primary).toBe('#18181B');
      expect(result.themeTokens.primaryForeground).toBe('#FFFFFF');
      expect(result.themeTokens.radiusValue).toBe('8px');
    });
  });

  describe('updateBrand', () => {
    it('derives tokens, increments version, and emits brand.updated on property change', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(mockBrand),
        upsert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BrandRepository;

      const mockEventBus = {
        emit: vi.fn().mockResolvedValue(undefined),
      } as unknown as TypedEventBus;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
        eventBus: mockEventBus,
      });

      const result = await service.updateBrand({
        primaryColor: '#0F172A', // slate-900 (changed)
        secondaryColor: '#64748B',
        accentColor: '#3B82F6',
        backgroundColor: '#FFFFFF',
        textColor: '#020617', // slate-950 (changed)
        radius: 'lg',
        fontKey: 'tajawal',
      });

      expect(result.primaryColor).toBe('#0F172A');
      expect(result.version).toBe(2); // incremented from 1
      expect(result.themeTokens.primary).toBe('#0F172A');
      expect(result.themeTokens.primaryForeground).toBe('#FFFFFF');
      expect(result.themeTokens.radiusValue).toBe('12px');
      expect(result.themeTokens.fontFamily).toContain('Tajawal');
      expect(mockEventBus.emit).toHaveBeenCalledWith('brand.updated', {
        businessId: 'biz_cafe_1',
        version: 2,
      });
    });

    it('preserves version and does NOT emit brand.updated when properties are unchanged', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(mockBrand),
        upsert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BrandRepository;

      const mockEventBus = {
        emit: vi.fn().mockResolvedValue(undefined),
      } as unknown as TypedEventBus;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
        eventBus: mockEventBus,
      });

      // Pass exact same properties as mockBrand
      const result = await service.updateBrand({
        primaryColor: '#18181B',
        secondaryColor: '#71717A',
        accentColor: '#0284C7',
        backgroundColor: '#FFFFFF',
        textColor: '#09090B',
        radius: 'md',
        fontKey: 'cairo',
      });

      expect(result.version).toBe(1); // Unchanged!
      expect(mockEventBus.emit).not.toHaveBeenCalled();
    });

    it('sets initial version to 1 when creating a brand for the first time', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BrandRepository;

      const mockEventBus = {
        emit: vi.fn().mockResolvedValue(undefined),
      } as unknown as TypedEventBus;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
        eventBus: mockEventBus,
      });

      const result = await service.updateBrand({
        primaryColor: '#18181B',
        backgroundColor: '#FFFFFF',
        textColor: '#09090B',
        radius: 'md',
        fontKey: 'cairo',
      });

      expect(result.version).toBe(1);
      expect(mockEventBus.emit).toHaveBeenCalledWith('brand.updated', {
        businessId: 'biz_cafe_1',
        version: 1,
      });
    });

    it('rejects low-contrast text on background with BadRequestError', async () => {
      const mockRepo = {} as BrandRepository;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
      });

      // White text on light-gray background fails 4.5:1 ratio
      await expect(
        service.updateBrand({
          primaryColor: '#000000',
          backgroundColor: '#F3F4F6',
          textColor: '#FFFFFF',
          radius: 'md',
          fontKey: 'cairo',
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it('rejects low-contrast primary on background with BadRequestError', async () => {
      const mockRepo = {} as BrandRepository;

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
      });

      // Light yellow primary (#FFFF99) on white (#FFFFFF) background fails 3:1 ratio
      await expect(
        service.updateBrand({
          primaryColor: '#FFFF99',
          backgroundColor: '#FFFFFF',
          textColor: '#000000',
          radius: 'md',
          fontKey: 'cairo',
        }),
      ).rejects.toThrow(BadRequestError);
    });
  });
});
