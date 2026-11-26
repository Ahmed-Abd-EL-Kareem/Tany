import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WalletService } from '@/modules/wallet/service.js';
import { FakeWalletClient } from '@/modules/wallet/clients/fake-wallet.client.js';
import type { WalletRepository } from '@/modules/wallet/repository.js';
import type { WalletClass, NewWalletClass } from '@/db/schema/wallet.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import { NotFoundError } from '@/platform/errors.js';

describe('WalletService', () => {
  let fakeClient: FakeWalletClient;
  let mockRepository: WalletRepository;
  let storedClasses: Map<string, WalletClass>;
  let service: WalletService;

  const mockProgram: Program = {
    id: 'prog-1',
    businessId: 'biz-1',
    name: 'Latte Stamp Card',
    slug: 'latte-stamps',
    type: 'stamps',
    stampsRequired: 6,
    rewardText: 'Free Latte',
    status: 'active',
    design: { primaryColor: '#F59E0B' },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBrand: BusinessBrand = {
    id: 'brand-1',
    businessId: 'biz-1',
    primaryColor: '#3B82F6',
    secondaryColor: null,
    accentColor: null,
    backgroundColor: '#FFFFFF',
    textColor: '#000000',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: 'https://example.com/logo.png',
    logoDarkUrl: null,
    faviconUrl: null,
    themeTokens: {},
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    fakeClient = new FakeWalletClient();
    storedClasses = new Map();

    mockRepository = {
      findByProgramId: vi.fn().mockImplementation(async (businessId: string, programId: string) => {
        const key = `${businessId}:${programId}`;
        return storedClasses.get(key) || null;
      }),
      findByClassId: vi.fn().mockImplementation(async (classId: string) => {
        for (const item of storedClasses.values()) {
          if (item.classId === classId) return item;
        }
        return null;
      }),
      create: vi.fn().mockImplementation(async (data: NewWalletClass) => {
        const record: WalletClass = {
          id: data.id,
          businessId: data.businessId,
          programId: data.programId,
          classId: data.classId,
          version: data.version ?? 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        storedClasses.set(`${data.businessId}:${data.programId}`, record);
        return record;
      }),
      updateVersion: vi.fn(),
      upsert: vi.fn().mockImplementation(async (data: NewWalletClass) => {
        const key = `${data.businessId}:${data.programId}`;
        const existing = storedClasses.get(key);
        if (existing) {
          const updated: WalletClass = {
            ...existing,
            classId: data.classId,
            version: existing.version + 1,
            updatedAt: new Date(),
          };
          storedClasses.set(key, updated);
          return updated;
        }
        const created: WalletClass = {
          id: data.id,
          businessId: data.businessId,
          programId: data.programId,
          classId: data.classId,
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        storedClasses.set(key, created);
        return created;
      }),
    } as unknown as WalletRepository;

    service = new WalletService({
      repository: mockRepository,
      client: fakeClient,
      programsService: {
        getProgramById: vi.fn().mockImplementation(async (businessId: string, id: string) => {
          if (businessId === mockProgram.businessId && id === mockProgram.id) {
            return mockProgram;
          }
          return null;
        }),
      },
      brandService: {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      },
      idGenerator: () => 'wallet-class-uuid-1',
      issuerId: '3388000000023247971',
      classPrefix: 'tany_dev',
    });
  });

  describe('syncProgramClass', () => {
    it('creates a new Google Wallet class and saves record in DB', async () => {
      const result = await service.syncProgramClass('biz-1', 'prog-1');

      expect(result.id).toBe('wallet-class-uuid-1');
      expect(result.businessId).toBe('biz-1');
      expect(result.programId).toBe('prog-1');
      expect(result.classId).toBe('3388000000023247971.tany_dev_prog_1');
      expect(result.version).toBe(1);

      // Verify fake client received the class
      const clientClass = await fakeClient.getClass(result.classId);
      expect(clientClass).not.toBeNull();
      expect(clientClass?.programName).toBe('Latte Stamp Card');
      expect(clientClass?.hexBackgroundColor).toBe('#F59E0B');
      expect(clientClass?.logoUrl).toBe('https://example.com/logo.png');
    });

    it('is idempotent: updates existing class and increments version on second sync', async () => {
      const first = await service.syncProgramClass('biz-1', 'prog-1');
      expect(first.version).toBe(1);

      const second = await service.syncProgramClass('biz-1', 'prog-1');
      expect(second.version).toBe(2);
      expect(second.classId).toBe(first.classId);
    });

    it('throws NotFoundError if program does not exist or belongs to another business', async () => {
      await expect(service.syncProgramClass('biz-1', 'nonexistent-prog')).rejects.toThrow(
        NotFoundError,
      );
      await expect(service.syncProgramClass('other-biz', 'prog-1')).rejects.toThrow(NotFoundError);
    });

    it('falls back cleanly if brand retrieval throws an error', async () => {
      const serviceWithoutBrand = new WalletService({
        repository: mockRepository,
        client: fakeClient,
        programsService: {
          getProgramById: vi.fn().mockResolvedValue({
            ...mockProgram,
            design: {},
          }),
        },
        brandService: {
          getBrand: vi.fn().mockRejectedValue(new Error('Brand not found')),
        },
        idGenerator: () => 'uuid-fallback',
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      const result = await serviceWithoutBrand.syncProgramClass('biz-1', 'prog-1');
      expect(result).toBeDefined();

      const clientClass = await fakeClient.getClass(result.classId);
      expect(clientClass?.hexBackgroundColor).toBe('#1E293B');
      expect(clientClass?.logoUrl).toBeUndefined();
    });
  });

  describe('getClassByProgram', () => {
    it('returns null if class has not been synced yet', async () => {
      const res = await service.getClassByProgram('biz-1', 'prog-1');
      expect(res).toBeNull();
    });

    it('returns the wallet class record after it is synced', async () => {
      await service.syncProgramClass('biz-1', 'prog-1');
      const res = await service.getClassByProgram('biz-1', 'prog-1');
      expect(res).not.toBeNull();
      expect(res?.classId).toBe('3388000000023247971.tany_dev_prog_1');
    });
  });
});
