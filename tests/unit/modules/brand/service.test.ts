import { describe, it, expect, vi } from 'vitest';
import { BrandService } from '@/modules/brand/service.js';
import { BadRequestError, NotFoundError } from '@/platform/errors.js';
import type { BrandRepository } from '@/modules/brand/repository.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { TypedEventBus } from '@/platform/events.js';
import type { StorageService } from '@/platform/storage.js';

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

  describe('uploadAsset', () => {
    const validPngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    it('uploads logo, updates logoUrl, increments version, and emits event', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(mockBrand),
        upsert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BrandRepository;

      const mockEventBus = {
        emit: vi.fn().mockResolvedValue(undefined),
      } as unknown as TypedEventBus;

      const mockStorage = {
        upload: vi.fn().mockResolvedValue({
          url: 'https://res.cloudinary.com/tany/logo_updated.png',
          publicId: 'tany/brands/biz_cafe_1/logo',
          format: 'png',
          bytes: 100,
        }),
      };

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
        eventBus: mockEventBus,
        storageService: mockStorage as unknown as StorageService,
      });

      const result = await service.uploadAsset({
        file: {
          buffer: validPngBuffer,
          mimetype: 'image/png',
          originalname: 'my-logo.png',
          size: validPngBuffer.length,
        },
        assetType: 'logo',
      });

      expect(mockStorage.upload).toHaveBeenCalledWith({
        buffer: validPngBuffer,
        mimetype: 'image/png',
        originalFilename: 'my-logo.png',
        folder: 'tany/brands/biz_cafe_1',
        publicId: 'logo',
      });

      expect(result.logoUrl).toBe('https://res.cloudinary.com/tany/logo_updated.png');
      expect(result.version).toBe(2); // incremented from 1
      expect(mockEventBus.emit).toHaveBeenCalledWith('brand.updated', {
        businessId: 'biz_cafe_1',
        version: 2,
      });
    });

    it('uploads favicon and updates faviconUrl', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(mockBrand),
        upsert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BrandRepository;

      const mockStorage = {
        upload: vi.fn().mockResolvedValue({
          url: 'https://res.cloudinary.com/tany/fav.png',
          publicId: 'tany/brands/biz_cafe_1/favicon',
          format: 'png',
          bytes: 50,
        }),
      };

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
        storageService: mockStorage as unknown as StorageService,
      });

      const result = await service.uploadAsset({
        file: {
          buffer: validPngBuffer,
          mimetype: 'image/png',
          originalname: 'favicon.png',
          size: validPngBuffer.length,
        },
        assetType: 'favicon',
      });

      expect(result.faviconUrl).toBe('https://res.cloudinary.com/tany/fav.png');
      expect(result.version).toBe(2);
    });

    it('creates brand with version 1 if no brand existed prior to asset upload', async () => {
      const mockRepo = {
        findByBusinessId: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockImplementation((val) => Promise.resolve(val)),
      } as unknown as BrandRepository;

      const mockStorage = {
        upload: vi.fn().mockResolvedValue({
          url: 'https://res.cloudinary.com/tany/new_logo.png',
          publicId: 'tany/brands/biz_cafe_1/logo',
          format: 'png',
          bytes: 80,
        }),
      };

      const service = new BrandService({
        repository: mockRepo,
        getTenantContext: () => mockTenantContext,
        storageService: mockStorage as unknown as StorageService,
      });

      const result = await service.uploadAsset({
        file: {
          buffer: validPngBuffer,
          mimetype: 'image/png',
          size: validPngBuffer.length,
        },
      });

      expect(result.logoUrl).toBe('https://res.cloudinary.com/tany/new_logo.png');
      expect(result.version).toBe(1);
    });
  });

  describe('getPublicBrandBySlug', () => {
    it('returns public brand when business and brand exist', async () => {
      const mockRepo = {
        findPublicBrandBySlug: vi.fn().mockResolvedValue({
          business: {
            id: 'biz_cafe_1',
            name: 'Al-Aseel Cafe',
            slug: 'al-aseel-cafe',
            status: 'active',
          },
          brand: mockBrand,
        }),
      } as unknown as BrandRepository;

      const service = new BrandService({ repository: mockRepo });
      const result = await service.getPublicBrandBySlug('al-aseel-cafe');

      expect(result.name).toBe('Al-Aseel Cafe');
      expect(result.slug).toBe('al-aseel-cafe');
      expect(result.primaryColor).toBe('#18181B');
      expect(result.version).toBe(1);
      expect('id' in result).toBe(false);
      expect('businessId' in result).toBe(false);
    });

    it('returns default brand for active business without custom branding', async () => {
      const mockRepo = {
        findPublicBrandBySlug: vi.fn().mockResolvedValue({
          business: {
            id: 'biz_cafe_2',
            name: 'New Coffee Shop',
            slug: 'new-coffee',
            status: 'active',
          },
          brand: null,
        }),
      } as unknown as BrandRepository;

      const service = new BrandService({ repository: mockRepo });
      const result = await service.getPublicBrandBySlug('new-coffee');

      expect(result.name).toBe('New Coffee Shop');
      expect(result.slug).toBe('new-coffee');
      expect(result.primaryColor).toBe('#18181B');
      expect(result.themeTokens.primary).toBe('#18181B');
      expect(result.version).toBe(1);
    });

    it('throws NotFoundError when business does not exist', async () => {
      const mockRepo = {
        findPublicBrandBySlug: vi.fn().mockResolvedValue(null),
      } as unknown as BrandRepository;

      const service = new BrandService({ repository: mockRepo });
      await expect(service.getPublicBrandBySlug('missing-shop')).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError when business is suspended or inactive', async () => {
      const mockRepo = {
        findPublicBrandBySlug: vi.fn().mockResolvedValue({
          business: {
            id: 'biz_cafe_3',
            name: 'Suspended Cafe',
            slug: 'suspended-cafe',
            status: 'suspended',
          },
          brand: mockBrand,
        }),
      } as unknown as BrandRepository;

      const service = new BrandService({ repository: mockRepo });
      await expect(service.getPublicBrandBySlug('suspended-cafe')).rejects.toThrow(NotFoundError);
    });
  });
});
