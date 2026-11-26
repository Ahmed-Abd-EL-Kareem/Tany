import { describe, it, expect, vi } from 'vitest';
import { ProgramsService } from '@/modules/programs/service.js';
import { NotFoundError, ConflictError, BadRequestError } from '@/platform/errors.js';
import type { Program } from '@/db/schema/programs.js';
import type { ProgramsRepository } from '@/modules/programs/repository.js';
import type { ProgramPlanLimitChecker } from '@/modules/programs/limits.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import { TypedEventBus } from '@/platform/events.js';

describe('ProgramsService', () => {
  const mockOwnerContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: [],
  };

  const mockProgram1: Program = {
    id: 'prg_1',
    businessId: 'biz_cafe_1',
    name: 'برنامج قهوة الصباح',
    slug: 'morning-coffee',
    type: 'stamps',
    stampsRequired: 10,
    rewardText: 'مشروب مجاني',
    status: 'draft',
    design: { primaryColor: '#3B82F6', icon: 'coffee' },
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const mockPublishedProgram: Program = {
    ...mockProgram1,
    id: 'prg_pub_1',
    status: 'published',
  };

  const mockArchivedProgram: Program = {
    ...mockProgram1,
    id: 'prg_arc_1',
    status: 'archived',
  };

  describe('listPrograms', () => {
    it('returns paginated programs for the tenant', async () => {
      const mockRepo = {
        list: vi.fn().mockResolvedValue({ items: [mockProgram1], total: 1 }),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.listPrograms({ page: 1, limit: 20 });

      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        status: undefined,
        page: 1,
        limit: 20,
      });
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });

    it('filters programs by status when provided', async () => {
      const mockRepo = {
        list: vi.fn().mockResolvedValue({ items: [mockPublishedProgram], total: 1 }),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const result = await service.listPrograms({ page: 1, limit: 10, status: 'published' });

      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        status: 'published',
        page: 1,
        limit: 10,
      });
      expect(result.data[0].status).toBe('published');
    });
  });

  describe('getProgram', () => {
    it('returns program details if it belongs to tenant', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockProgram1),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const program = await service.getProgram('prg_1');

      expect(mockRepo.findById).toHaveBeenCalledWith('biz_cafe_1', 'prg_1');
      expect(program.id).toBe('prg_1');
    });

    it('throws NotFoundError if program does not exist or tenant mismatch', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(null),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.getProgram('non_existent')).rejects.toThrow(NotFoundError);
    });
  });

  describe('createProgram', () => {
    it('creates program in draft status and auto-generates slug from name', async () => {
      const mockRepo = {
        slugExists: vi.fn().mockResolvedValue(false),
        create: vi
          .fn()
          .mockImplementation((data) =>
            Promise.resolve({ ...data, createdAt: new Date(), updatedAt: new Date() }),
          ),
      } as unknown as ProgramsRepository;

      const mockLimitChecker = {
        checkProgramLimit: vi.fn().mockResolvedValue(undefined),
      } as unknown as ProgramPlanLimitChecker;

      const mockEventBus = new TypedEventBus();
      const emitSpy = vi.spyOn(mockEventBus, 'emit');

      const service = new ProgramsService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
        idGenerator: () => 'prg_new_123',
        eventBus: mockEventBus,
      });

      const result = await service.createProgram({
        name: 'برنامج الولاء للقهوة',
        stampsRequired: 10,
        rewardText: 'كوب قهوة مجاني',
      });

      expect(mockLimitChecker.checkProgramLimit).toHaveBeenCalledWith('biz_cafe_1');
      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'prg_new_123',
          businessId: 'biz_cafe_1',
          name: 'برنامج الولاء للقهوة',
          status: 'draft',
          type: 'stamps',
          stampsRequired: 10,
          rewardText: 'كوب قهوة مجاني',
        }),
      );
      expect(emitSpy).toHaveBeenCalledWith('program.created', {
        businessId: 'biz_cafe_1',
        programId: 'prg_new_123',
        name: 'برنامج الولاء للقهوة',
        slug: expect.any(String),
      });
      expect(result.status).toBe('draft');
    });

    it('uses normalized custom slug when provided and unique', async () => {
      const mockRepo = {
        slugExists: vi.fn().mockResolvedValue(false),
        create: vi
          .fn()
          .mockImplementation((data) =>
            Promise.resolve({ ...data, createdAt: new Date(), updatedAt: new Date() }),
          ),
      } as unknown as ProgramsRepository;

      const mockLimitChecker = {
        checkProgramLimit: vi.fn().mockResolvedValue(undefined),
      } as unknown as ProgramPlanLimitChecker;

      const service = new ProgramsService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
        idGenerator: () => 'prg_custom_1',
      });

      const result = await service.createProgram({
        name: 'Custom Program',
        slug: 'custom-promo-2026',
        stampsRequired: 8,
        rewardText: 'Free Pastry',
      });

      expect(mockRepo.slugExists).toHaveBeenCalledWith('custom-promo-2026');
      expect(result.slug).toBe('custom-promo-2026');
    });

    it('throws ConflictError if provided custom slug already exists', async () => {
      const mockRepo = {
        slugExists: vi.fn().mockResolvedValue(true),
      } as unknown as ProgramsRepository;

      const mockLimitChecker = {
        checkProgramLimit: vi.fn().mockResolvedValue(undefined),
      } as unknown as ProgramPlanLimitChecker;

      const service = new ProgramsService({
        repository: mockRepo,
        limitChecker: mockLimitChecker,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(
        service.createProgram({
          name: 'Duplicate Program',
          slug: 'existing-slug',
          stampsRequired: 5,
          rewardText: 'Reward',
        }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('updateProgram', () => {
    it('updates allowed fields on draft program', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockProgram1),
        slugExists: vi.fn().mockResolvedValue(false),
        update: vi
          .fn()
          .mockImplementation((_bizId, _id, data) =>
            Promise.resolve({ ...mockProgram1, ...data, updatedAt: new Date() }),
          ),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const updated = await service.updateProgram('prg_1', {
        name: 'اسم محدث',
        stampsRequired: 12,
        rewardText: 'مشروب كبير مجاني',
      });

      expect(updated.name).toBe('اسم محدث');
      expect(updated.stampsRequired).toBe(12);
      expect(mockRepo.update).toHaveBeenCalledWith('biz_cafe_1', 'prg_1', {
        name: 'اسم محدث',
        stampsRequired: 12,
        rewardText: 'مشروب كبير مجاني',
      });
    });

    it('throws BadRequestError if program is archived', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockArchivedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.updateProgram('prg_arc_1', { name: 'New Name' })).rejects.toThrow(
        BadRequestError,
      );
    });

    it('rejects updating stampsRequired on published program', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.updateProgram('prg_pub_1', { stampsRequired: 15 })).rejects.toThrow(
        BadRequestError,
      );
    });

    it('rejects updating slug on published program', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(
        service.updateProgram('prg_pub_1', { slug: 'new-published-slug' }),
      ).rejects.toThrow(BadRequestError);
    });

    it('allows updating name, rewardText, and design on published program', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
        update: vi
          .fn()
          .mockImplementation((_bizId, _id, data) =>
            Promise.resolve({ ...mockPublishedProgram, ...data, updatedAt: new Date() }),
          ),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const updated = await service.updateProgram('prg_pub_1', {
        name: 'Published Card Renamed',
        rewardText: 'New Reward Text',
      });

      expect(updated.name).toBe('Published Card Renamed');
      expect(updated.rewardText).toBe('New Reward Text');
    });

    it('throws ConflictError if updated slug collides with another program', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockProgram1),
        slugExists: vi.fn().mockResolvedValue(true),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.updateProgram('prg_1', { slug: 'already-taken-slug' })).rejects.toThrow(
        ConflictError,
      );
    });
  });

  describe('publishProgram', () => {
    it('transitions draft program to published and emits event', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockProgram1),
        update: vi.fn().mockResolvedValue({ ...mockProgram1, status: 'published' }),
      } as unknown as ProgramsRepository;

      const mockEventBus = new TypedEventBus();
      const emitSpy = vi.spyOn(mockEventBus, 'emit');

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        eventBus: mockEventBus,
      });

      const result = await service.publishProgram('prg_1');

      expect(mockRepo.update).toHaveBeenCalledWith('biz_cafe_1', 'prg_1', {
        status: 'published',
      });
      expect(emitSpy).toHaveBeenCalledWith('program.published', {
        businessId: 'biz_cafe_1',
        programId: 'prg_1',
        slug: 'morning-coffee',
      });
      expect(result.status).toBe('published');
    });

    it('throws BadRequestError if program is already published', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.publishProgram('prg_pub_1')).rejects.toThrow(BadRequestError);
    });

    it('throws BadRequestError if program is archived', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockArchivedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.publishProgram('prg_arc_1')).rejects.toThrow(BadRequestError);
    });
  });

  describe('archiveProgram', () => {
    it('transitions published program to archived and emits event', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
        update: vi.fn().mockResolvedValue({ ...mockPublishedProgram, status: 'archived' }),
      } as unknown as ProgramsRepository;

      const mockEventBus = new TypedEventBus();
      const emitSpy = vi.spyOn(mockEventBus, 'emit');

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
        eventBus: mockEventBus,
      });

      const result = await service.archiveProgram('prg_pub_1');

      expect(mockRepo.update).toHaveBeenCalledWith('biz_cafe_1', 'prg_pub_1', {
        status: 'archived',
      });
      expect(emitSpy).toHaveBeenCalledWith('program.archived', {
        businessId: 'biz_cafe_1',
        programId: 'prg_pub_1',
      });
      expect(result.status).toBe('archived');
    });

    it('throws BadRequestError if program is already archived', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockArchivedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(service.archiveProgram('prg_arc_1')).rejects.toThrow(BadRequestError);
    });
  });

  describe('getPublishedProgramBySlug', () => {
    it('returns published program by slug', async () => {
      const mockRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({ repository: mockRepo });
      const result = await service.getPublishedProgramBySlug('morning-coffee');

      expect(result).not.toBeNull();
      expect(result?.id).toBe('prg_pub_1');
    });

    it('returns null if program is draft or archived', async () => {
      const mockRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockProgram1), // draft
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({ repository: mockRepo });
      const result = await service.getPublishedProgramBySlug('morning-coffee');

      expect(result).toBeNull();
    });

    it('returns null if program does not exist', async () => {
      const mockRepo = {
        findBySlug: vi.fn().mockResolvedValue(null),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({ repository: mockRepo });
      const result = await service.getPublishedProgramBySlug('unknown');

      expect(result).toBeNull();
    });
  });

  describe('generateJoinQr', () => {
    it('generates QR code for an active program', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockProgram1),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const { qr, filename, joinUrl } = await service.generateJoinQr('prg_1', {
        format: 'png',
        size: 256,
        margin: 2,
      });

      expect(mockRepo.findById).toHaveBeenCalledWith('biz_cafe_1', 'prg_1');
      expect(qr.format).toBe('png');
      expect(qr.mimeType).toBe('image/png');
      expect(Buffer.isBuffer(qr.data)).toBe(true);
      expect(filename).toBe('qr-morning-coffee.png');
      expect(joinUrl).toContain('/join/morning-coffee');
    });

    it('generates SVG QR code when format is svg', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockProgram1),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      const { qr, filename } = await service.generateJoinQr('prg_1', {
        format: 'svg',
      });

      expect(qr.format).toBe('svg');
      expect(qr.mimeType).toBe('image/svg+xml');
      expect(typeof qr.data).toBe('string');
      expect(filename).toBe('qr-morning-coffee.svg');
    });

    it('throws NotFoundError if program does not exist', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(null),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(
        service.generateJoinQr('missing_id', { format: 'png', size: 512, margin: 4 }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws BadRequestError if program is archived', async () => {
      const mockRepo = {
        findById: vi.fn().mockResolvedValue(mockArchivedProgram),
      } as unknown as ProgramsRepository;

      const service = new ProgramsService({
        repository: mockRepo,
        getTenantContext: () => mockOwnerContext,
      });

      await expect(
        service.generateJoinQr('prg_arc_1', { format: 'png', size: 512, margin: 4 }),
      ).rejects.toThrow(BadRequestError);
    });
  });
});
