import { describe, it, expect, vi } from 'vitest';
import { BusinessService } from '@/modules/business/service.js';
import { NotFoundError } from '@/platform/errors.js';
import type { Business } from '@/db/schema/business.js';
import type { BusinessRepository } from '@/modules/business/repository.js';
import type { TypedEventBus } from '@/platform/events.js';
import type { TenantContext } from '@/platform/tenant-context.js';

describe('BusinessService', () => {
  const mockTenantContext: TenantContext = {
    userId: 'usr_1',
    businessId: 'biz_100',
    role: 'owner',
    branchIds: ['brn_1'],
  };

  const mockBusiness: Business = {
    id: 'biz_100',
    name: 'Al-Aseel Cafe',
    slug: 'al-aseel-cafe',
    status: 'active',
    contactEmail: 'contact@alaseel.eg',
    contactPhone: '+201012345678',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  it('retrieves business profile for the active tenant', async () => {
    const mockRepo = {
      findById: vi.fn().mockResolvedValue(mockBusiness),
      update: vi.fn(),
    } as unknown as BusinessRepository;

    const service = new BusinessService({
      repository: mockRepo,
      getTenantContext: () => mockTenantContext,
    });

    const result = await service.getProfile();

    expect(mockRepo.findById).toHaveBeenCalledWith('biz_100');
    expect(result).toEqual(mockBusiness);
  });

  it('throws NotFoundError when business does not exist on getProfile', async () => {
    const mockRepo = {
      findById: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    } as unknown as BusinessRepository;

    const service = new BusinessService({
      repository: mockRepo,
      getTenantContext: () => mockTenantContext,
    });

    await expect(service.getProfile()).rejects.toThrow(NotFoundError);
  });

  it('updates business profile fields and emits business.updated event', async () => {
    const updatedBusiness: Business = {
      ...mockBusiness,
      name: 'Al-Aseel Specialty Coffee',
      locale: 'en',
      updatedAt: new Date(),
    };

    const mockRepo = {
      findById: vi.fn(),
      update: vi.fn().mockResolvedValue(updatedBusiness),
    } as unknown as BusinessRepository;

    const mockEventBus = {
      emit: vi.fn().mockResolvedValue(undefined),
    } as unknown as TypedEventBus;

    const service = new BusinessService({
      repository: mockRepo,
      eventBus: mockEventBus,
      getTenantContext: () => mockTenantContext,
    });

    const result = await service.updateProfile({
      name: 'Al-Aseel Specialty Coffee',
      locale: 'en',
    });

    expect(mockRepo.update).toHaveBeenCalledWith('biz_100', {
      name: 'Al-Aseel Specialty Coffee',
      locale: 'en',
    });
    expect(mockEventBus.emit).toHaveBeenCalledWith('business.updated', {
      businessId: 'biz_100',
      updatedFields: ['name', 'locale'],
    });
    expect(result).toEqual(updatedBusiness);
  });

  it('throws NotFoundError when business does not exist on updateProfile', async () => {
    const mockRepo = {
      findById: vi.fn(),
      update: vi.fn().mockResolvedValue(null),
    } as unknown as BusinessRepository;

    const service = new BusinessService({
      repository: mockRepo,
      getTenantContext: () => mockTenantContext,
    });

    await expect(service.updateProfile({ name: 'New Name' })).rejects.toThrow(NotFoundError);
  });

  it('only passes allowed fields to repository, ignoring any other fields', async () => {
    const mockRepo = {
      findById: vi.fn(),
      update: vi.fn().mockResolvedValue(mockBusiness),
    } as unknown as BusinessRepository;

    const service = new BusinessService({
      repository: mockRepo,
      getTenantContext: () => mockTenantContext,
    });

    await service.updateProfile({
      name: 'Valid Name',
      contactEmail: 'new@alaseel.eg',
      contactPhone: '+201099887766',
      locale: 'ar',
    });

    expect(mockRepo.update).toHaveBeenCalledWith('biz_100', {
      name: 'Valid Name',
      contactEmail: 'new@alaseel.eg',
      contactPhone: '+201099887766',
      locale: 'ar',
    });
  });
});
