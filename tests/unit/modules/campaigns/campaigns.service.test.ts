import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampaignsService } from '@/modules/campaigns/service.js';
import { SegmentResolver } from '@/modules/campaigns/segments.js';
import type { CampaignsRepository } from '@/modules/campaigns/repository.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { CardsService } from '@/modules/cards/index.js';
import type { ProgramsService } from '@/modules/programs/index.js';
import type { Campaign } from '@/db/schema/campaigns.js';
import type { Customer } from '@/db/schema/customers.js';
import type { Card } from '@/db/schema/cards.js';
import type { Program } from '@/db/schema/programs.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import { BadRequestError, NotFoundError } from '@/platform/errors.js';
import type { CampaignSendingWorker } from '@/modules/campaigns/worker.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/db/schema/index.js';

describe('CampaignsService & SegmentResolver (Step 8.4)', () => {
  const FIXED_NOW = new Date('2026-11-25T12:00:00.000Z');
  const tenantContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: [],
  };

  function makeCampaign(overrides: Partial<Campaign> = {}): Campaign {
    return {
      id: 'cmp_1',
      businessId: 'biz_cafe_1',
      name: 'حملة العودة',
      message: 'خصم 20% بمناسبة عودتك!',
      channel: 'whatsapp',
      templateName: null,
      templateLanguage: null,
      templateComponents: null,
      segmentType: 'all',
      segmentConfig: {},
      status: 'draft',
      scheduledAt: null,
      sentAt: null,
      totalRecipients: 0,
      successfulSends: 0,
      failedSends: 0,
      createdBy: 'usr_owner_1',
      createdAt: new Date('2026-11-20T10:00:00.000Z'),
      updatedAt: new Date('2026-11-20T10:00:00.000Z'),
      ...overrides,
    };
  }

  function makeCustomer(overrides: Partial<Customer> = {}): Customer {
    return {
      id: 'cst_1',
      businessId: 'biz_cafe_1',
      name: 'أحمد محمود',
      phone: '+201012345678',
      notes: null,
      marketingConsent: true,
      consentAt: new Date('2026-10-01T10:00:00.000Z'),
      consentSource: 'public_join',
      privacyPolicyVersion: null,
      consentTextVersion: null,
      deletedAt: null,
      createdAt: new Date('2026-10-01T10:00:00.000Z'),
      updatedAt: new Date('2026-10-01T10:00:00.000Z'),
      ...overrides,
    };
  }

  function makeCard(overrides: Partial<Card> = {}): Card {
    return {
      id: 'crd_1',
      businessId: 'biz_cafe_1',
      programId: 'prg_coffee',
      customerId: 'cst_1',
      publicId: 'pub_1',
      cardTokenHash: 'hash_1',
      stamps: 5,
      rewardsAvailable: 0,
      lastVisitAt: new Date('2026-10-15T10:00:00.000Z'),
      createdAt: new Date('2026-10-01T10:00:00.000Z'),
      updatedAt: new Date('2026-10-15T10:00:00.000Z'),
      ...overrides,
    };
  }

  function makeProgram(overrides: Partial<Program> = {}): Program {
    return {
      id: 'prg_coffee',
      businessId: 'biz_cafe_1',
      name: 'قهوة الصباح',
      slug: 'morning-coffee',
      type: 'stamps',
      stampsRequired: 10,
      rewardText: 'مشروب مجاني',
      status: 'published',
      design: {},
      createdAt: new Date('2026-09-01T10:00:00.000Z'),
      updatedAt: new Date('2026-09-01T10:00:00.000Z'),
      ...overrides,
    };
  }

  describe('CampaignsService CRUD & State Machine', () => {
    let mockRepo: Partial<CampaignsRepository>;
    let mockResolver: Partial<SegmentResolver>;
    let service: CampaignsService;

    beforeEach(() => {
      mockRepo = {
        findById: vi.fn(),
        list: vi.fn(),
        create: vi.fn(async (data) => makeCampaign(data as Partial<Campaign>)),
        update: vi.fn(async (_biz, _id, data) => makeCampaign(data as Partial<Campaign>)),
        delete: vi.fn(async () => true),
        listSendingCampaigns: vi.fn(async () => []),
        hasRemainingWork: vi.fn(async () => false),
        updateSendProgress: vi.fn(async (_biz, _id, data) =>
          makeCampaign(data as Partial<Campaign>),
        ),
      };

      mockResolver = {
        resolveAudience: vi.fn(async () => []),
      };

      service = new CampaignsService({
        repository: mockRepo as CampaignsRepository,
        segmentResolver: mockResolver as SegmentResolver,
        getTenantContext: () => tenantContext,
        idGenerator: () => 'cmp_generated_1',
        now: () => FIXED_NOW,
      });
    });

    it('creates a campaign in draft status scoped to active business', async () => {
      const created = await service.createCampaign({
        name: '  عرض الجمعة  ',
        message: '  احصل على ختم مضاعف اليوم  ',
        channel: 'whatsapp',
        segmentType: 'inactive_days',
        segmentConfig: { inactiveDays: 30 },
      });

      expect(created.id).toBe('cmp_generated_1');
      expect(created.businessId).toBe('biz_cafe_1');
      expect(created.status).toBe('draft');
      expect(created.name).toBe('عرض الجمعة');
      expect(created.message).toBe('احصل على ختم مضاعف اليوم');
      expect(created.createdBy).toBe('usr_owner_1');
      expect(mockRepo.create).toHaveBeenCalledTimes(1);
    });

    it('rejects creating inactive_days campaign without inactiveDays', async () => {
      await expect(
        service.createCampaign({
          name: 'حملة غير مكتملة',
          message: 'رسالة',
          segmentType: 'inactive_days',
          segmentConfig: {},
        }),
      ).rejects.toThrowError(BadRequestError);
    });

    it('lists campaigns with pagination metadata', async () => {
      vi.mocked(mockRepo.list!).mockResolvedValue({
        items: [makeCampaign()],
        total: 1,
      });

      const result = await service.listCampaigns({ page: 1, limit: 20, status: 'draft' });

      expect(result.data).toHaveLength(1);
      expect(result.meta).toEqual({
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        status: 'draft',
        page: 1,
        limit: 20,
      });
    });

    it('throws NotFoundError when getting a non-existent or cross-tenant campaign', async () => {
      vi.mocked(mockRepo.findById!).mockResolvedValue(null);

      await expect(service.getCampaign('cmp_other_shop')).rejects.toThrowError(NotFoundError);
      expect(mockRepo.findById).toHaveBeenCalledWith('biz_cafe_1', 'cmp_other_shop');
    });

    it('updates a draft campaign and rejects updates on non-draft campaigns', async () => {
      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'draft' }));
      const updated = await service.updateCampaign('cmp_1', { name: 'اسم جديد' });
      expect(updated.name).toBe('اسم جديد');

      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'scheduled' }));
      await expect(service.updateCampaign('cmp_1', { name: 'تعديل' })).rejects.toThrow(
        /Only draft campaigns can be edited/,
      );

      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'completed' }));
      await expect(service.updateCampaign('cmp_1', { name: 'تعديل' })).rejects.toThrowError(
        BadRequestError,
      );
    });

    it('deletes draft or cancelled campaigns and rejects deleting scheduled/sending/completed', async () => {
      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'draft' }));
      await expect(service.deleteCampaign('cmp_1')).resolves.toBeUndefined();

      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'cancelled' }));
      await expect(service.deleteCampaign('cmp_1')).resolves.toBeUndefined();

      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'scheduled' }));
      await expect(service.deleteCampaign('cmp_1')).rejects.toThrow(
        /Only draft or cancelled campaigns can be deleted/,
      );
    });

    it('schedules a draft campaign when timestamp is strictly in the future', async () => {
      const futureIso = '2026-11-26T12:00:00.000Z';
      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'draft' }));

      const scheduled = await service.scheduleCampaign('cmp_1', futureIso);

      expect(scheduled.status).toBe('scheduled');
      expect(scheduled.scheduledAt).toEqual(new Date(futureIso));
    });

    it('rejects scheduling in the past or equal to current time', async () => {
      vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status: 'draft' }));

      await expect(service.scheduleCampaign('cmp_1', '2026-11-24T12:00:00.000Z')).rejects.toThrow(
        /future date and time/,
      );

      await expect(service.scheduleCampaign('cmp_1', FIXED_NOW.toISOString())).rejects.toThrow(
        /future date and time/,
      );
    });

    it('rejects scheduling cancelled, sending, or completed campaigns', async () => {
      for (const status of ['cancelled', 'sending', 'completed'] as const) {
        vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status }));
        await expect(
          service.scheduleCampaign('cmp_1', '2026-12-01T12:00:00.000Z'),
        ).rejects.toThrowError(BadRequestError);
      }
    });

    it('cancels draft or scheduled campaigns and clears scheduledAt', async () => {
      vi.mocked(mockRepo.findById!).mockResolvedValue(
        makeCampaign({ status: 'scheduled', scheduledAt: new Date('2026-12-01T12:00:00.000Z') }),
      );

      const cancelled = await service.cancelCampaign('cmp_1');
      expect(cancelled.status).toBe('cancelled');
      expect(cancelled.scheduledAt).toBeNull();
    });

    it('rejects cancelling completed, sending, or already cancelled campaigns', async () => {
      for (const status of ['completed', 'sending', 'cancelled'] as const) {
        vi.mocked(mockRepo.findById!).mockResolvedValue(makeCampaign({ status }));
        await expect(service.cancelCampaign('cmp_1')).rejects.toThrowError(BadRequestError);
      }
    });

    it('previews audience count and limits sample recipients', async () => {
      vi.mocked(mockRepo.findById!).mockResolvedValue(
        makeCampaign({ segmentType: 'near_reward', segmentConfig: { stampsAway: 2 } }),
      );
      vi.mocked(mockResolver.resolveAudience!).mockResolvedValue([
        {
          customerId: 'cst_1',
          name: 'أحمد',
          phone: '+201012345678',
          lastVisitAt: null,
          stampsRemaining: 1,
        },
        {
          customerId: 'cst_2',
          name: 'سارة',
          phone: '+201098765432',
          lastVisitAt: null,
          stampsRemaining: 2,
        },
        {
          customerId: 'cst_3',
          name: 'كريم',
          phone: '+201112345678',
          lastVisitAt: null,
          stampsRemaining: 2,
        },
      ]);

      const preview = await service.previewAudience('cmp_1', 2);

      expect(preview.campaignId).toBe('cmp_1');
      expect(preview.segmentType).toBe('near_reward');
      expect(preview.totalCount).toBe(3);
      expect(preview.sample).toHaveLength(2);
      expect(preview.sample[0]?.customerId).toBe('cst_1');
    });

    it('reconciles stranded campaigns without active jobs (TNY-027)', async () => {
      const mockWorker = {
        enqueue: vi.fn(),
      };
      const stranded = makeCampaign({ id: 'cmp_stranded_1', status: 'sending' });
      vi.mocked(mockRepo.listSendingCampaigns!).mockResolvedValue([stranded]);
      vi.mocked(mockRepo.hasRemainingWork!).mockResolvedValue(true);

      const mockDb = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [], // No active background job found!
            }),
          }),
        }),
      };

      const testService = new CampaignsService({
        repository: mockRepo as CampaignsRepository,
        segmentResolver: mockResolver as SegmentResolver,
        worker: mockWorker as never,
        db: mockDb as never,
        getTenantContext: () => tenantContext,
        now: () => FIXED_NOW,
      });

      const reconciledCount = await testService.reconcileStrandedCampaigns(FIXED_NOW);
      expect(reconciledCount).toBe(1);
      expect(mockWorker.enqueue).toHaveBeenCalledWith('biz_cafe_1', 'cmp_stranded_1');
    });
  });

  describe('SegmentResolver (via Module APIs)', () => {
    let mockCustomersService: Partial<CustomersService>;
    let mockCardsService: Partial<CardsService>;
    let mockProgramsService: Partial<ProgramsService>;
    let resolver: SegmentResolver;

    beforeEach(() => {
      mockCustomersService = {
        getConsentingCustomers: vi.fn(async () => []),
      };
      mockCardsService = {
        getCardsByBusiness: vi.fn(async () => []),
      };
      mockProgramsService = {
        getPublishedPrograms: vi.fn(async () => []),
      };

      resolver = new SegmentResolver({
        customersService: mockCustomersService as CustomersService,
        cardsService: mockCardsService as CardsService,
        programsService: mockProgramsService as ProgramsService,
        now: () => FIXED_NOW,
      });
    });

    it('excludes non-consenting, deleted, or invalid-phone customers in "all" segment', async () => {
      vi.mocked(mockCustomersService.getConsentingCustomers!).mockResolvedValue([
        makeCustomer({ id: 'cst_valid', phone: '+201012345678', marketingConsent: true }),
        makeCustomer({ id: 'cst_opted_out', phone: '+201022222222', marketingConsent: false }),
        makeCustomer({
          id: 'cst_deleted',
          phone: '+201033333333',
          marketingConsent: true,
          deletedAt: new Date(),
        }),
        makeCustomer({ id: 'cst_bad_phone', phone: 'invalid', marketingConsent: true }),
      ]);

      const recipients = await resolver.resolveAudience('biz_cafe_1', 'all', {});

      expect(recipients).toHaveLength(1);
      expect(recipients[0]?.customerId).toBe('cst_valid');
    });

    it('resolves inactive_days segment accurately using card lastVisitAt and cutoff date', async () => {
      vi.mocked(mockCustomersService.getConsentingCustomers!).mockResolvedValue([
        makeCustomer({
          id: 'cst_inactive_40d',
          phone: '+201011111111',
          createdAt: new Date('2026-09-01T12:00:00.000Z'),
        }),
        makeCustomer({
          id: 'cst_active_5d',
          phone: '+201022222222',
          createdAt: new Date('2026-09-01T12:00:00.000Z'),
        }),
        makeCustomer({
          id: 'cst_new_no_card_2d',
          phone: '+201033333333',
          createdAt: new Date('2026-11-23T12:00:00.000Z'),
        }),
        makeCustomer({
          id: 'cst_multi_card_recent',
          phone: '+201044444444',
          createdAt: new Date('2026-08-01T12:00:00.000Z'),
        }),
      ]);

      vi.mocked(mockCardsService.getCardsByBusiness!).mockResolvedValue([
        // 40 days ago (<= 30 days cutoff) -> INACTIVE
        makeCard({
          id: 'crd_1',
          customerId: 'cst_inactive_40d',
          lastVisitAt: new Date('2026-10-16T12:00:00.000Z'),
        }),
        // 5 days ago -> ACTIVE (excluded)
        makeCard({
          id: 'crd_2',
          customerId: 'cst_active_5d',
          lastVisitAt: new Date('2026-11-20T12:00:00.000Z'),
        }),
        // Has one old card and one recent card -> ACTIVE overall (excluded)
        makeCard({
          id: 'crd_3',
          customerId: 'cst_multi_card_recent',
          programId: 'prg_1',
          lastVisitAt: new Date('2026-09-10T12:00:00.000Z'),
        }),
        makeCard({
          id: 'crd_4',
          customerId: 'cst_multi_card_recent',
          programId: 'prg_2',
          lastVisitAt: new Date('2026-11-22T12:00:00.000Z'),
        }),
      ]);

      const recipients = await resolver.resolveAudience('biz_cafe_1', 'inactive_days', {
        inactiveDays: 30,
      });

      expect(recipients.map((r) => r.customerId)).toEqual(['cst_inactive_40d']);
    });

    it('resolves near_reward segment for published programs within stampsAway threshold', async () => {
      vi.mocked(mockCustomersService.getConsentingCustomers!).mockResolvedValue([
        makeCustomer({ id: 'cst_1_away', phone: '+201011111111' }),
        makeCustomer({ id: 'cst_2_away', phone: '+201022222222' }),
        makeCustomer({ id: 'cst_5_away', phone: '+201033333333' }),
        makeCustomer({ id: 'cst_full', phone: '+201044444444' }),
        makeCustomer({ id: 'cst_draft_prog', phone: '+201055555555' }),
      ]);

      vi.mocked(mockProgramsService.getPublishedPrograms!).mockResolvedValue([
        makeProgram({ id: 'prg_coffee', stampsRequired: 10, status: 'published' }),
      ]);

      vi.mocked(mockCardsService.getCardsByBusiness!).mockResolvedValue([
        makeCard({ id: 'crd_1', customerId: 'cst_1_away', programId: 'prg_coffee', stamps: 9 }),
        makeCard({ id: 'crd_2', customerId: 'cst_2_away', programId: 'prg_coffee', stamps: 8 }),
        makeCard({ id: 'crd_3', customerId: 'cst_5_away', programId: 'prg_coffee', stamps: 5 }),
        makeCard({ id: 'crd_4', customerId: 'cst_full', programId: 'prg_coffee', stamps: 10 }),
        // Program not in published list -> ignored
        makeCard({
          id: 'crd_5',
          customerId: 'cst_draft_prog',
          programId: 'prg_archived',
          stamps: 9,
        }),
      ]);

      const recipients = await resolver.resolveAudience('biz_cafe_1', 'near_reward', {
        stampsAway: 2,
      });

      expect(recipients).toHaveLength(2);
      expect(recipients).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ customerId: 'cst_1_away', stampsRemaining: 1 }),
          expect.objectContaining({ customerId: 'cst_2_away', stampsRemaining: 2 }),
        ]),
      );
    });
  });

  describe('Campaign Template Fields Persistence (TNY-041)', () => {
    it('persists templateName, templateLanguage, and templateComponents on createCampaign', async () => {
      let createdPayload: Partial<Campaign> | null = null;
      const repo = {
        create: vi.fn(async (data) => {
          createdPayload = data;
          return makeCampaign(data);
        }),
      } as unknown as CampaignsRepository;

      const s = new CampaignsService({
        repository: repo,
        getTenantContext: () => tenantContext,
      });

      await s.createCampaign({
        name: 'حملة القوالب المعتمدة',
        message: 'رسالة تذكير',
        channel: 'whatsapp',
        templateName: 'loyalty_reward_v1',
        templateLanguage: 'ar',
        templateComponents: [{ type: 'body', parameters: [{ type: 'text', text: '5' }] }],
      });

      expect(createdPayload).not.toBeNull();
      expect(createdPayload!.templateName).toBe('loyalty_reward_v1');
      expect(createdPayload!.templateLanguage).toBe('ar');
      expect(createdPayload!.templateComponents).toEqual([
        { type: 'body', parameters: [{ type: 'text', text: '5' }] },
      ]);
    });

    it('persists template updates while preserving omitted fields on updateCampaign', async () => {
      let updatedPayload: Partial<Campaign> | null = null;
      const existingCampaign = makeCampaign({
        templateName: 'old_template',
        templateLanguage: 'ar',
        templateComponents: [{ type: 'body' }],
      });

      const repo = {
        findById: vi.fn(async () => existingCampaign),
        update: vi.fn(async (_biz, _id, data) => {
          updatedPayload = data;
          return { ...existingCampaign, ...data };
        }),
      } as unknown as CampaignsRepository;

      const s = new CampaignsService({
        repository: repo,
        getTenantContext: () => tenantContext,
      });

      await s.updateCampaign('cmp_1', {
        templateName: 'new_template_v2',
      });

      expect(updatedPayload).not.toBeNull();
      expect(updatedPayload!.templateName).toBe('new_template_v2');
      expect(updatedPayload!.templateLanguage).toBeUndefined();
    });

    it('rejects template fields on wallet campaigns in API schemas (TNY-041)', async () => {
      const { createCampaignSchema, updateCampaignSchema } =
        await import('@/modules/campaigns/schemas.js');

      const invalidCreate = createCampaignSchema.safeParse({
        name: 'حملة محفظة خاطئة',
        message: 'رسالة محفظة',
        channel: 'wallet',
        templateName: 'not_allowed_for_wallet',
      });
      expect(invalidCreate.success).toBe(false);

      const invalidUpdate = updateCampaignSchema.safeParse({
        channel: 'wallet',
        templateName: 'not_allowed_for_wallet',
      });
      expect(invalidUpdate.success).toBe(false);

      const validWhatsApp = createCampaignSchema.safeParse({
        name: 'حملة واتساب صحيحة',
        message: 'رسالة واتساب',
        channel: 'whatsapp',
        templateName: 'allowed_template',
      });
      expect(validWhatsApp.success).toBe(true);
    });

    it('launches due scheduled campaigns (TNY-043)', async () => {
      const dueCampaign = makeCampaign({
        id: 'cmp_due_1',
        status: 'scheduled',
        scheduledAt: new Date('2026-11-20T10:00:00.000Z'),
      });

      const repo = {
        findDueScheduledCampaigns: vi.fn(async () => [dueCampaign]),
        createPendingSends: vi.fn(async () => []),
        update: vi.fn(async (_biz, _id, data) => ({ ...dueCampaign, ...data })),
      } as unknown as CampaignsRepository;

      const resolver = {
        resolveAudience: vi.fn(async () => [{ customerId: 'cst_1', phone: '+201012345678' }]),
      } as unknown as SegmentResolver;

      const worker = {
        enqueue: vi.fn(),
      };

      const s = new CampaignsService({
        repository: repo,
        segmentResolver: resolver,
        worker: worker as unknown as CampaignSendingWorker,
        getTenantContext: () => tenantContext,
        now: () => FIXED_NOW,
        db: {} as unknown as PostgresJsDatabase<typeof schema>,
      });

      const launched = await s.processDueScheduledCampaigns(FIXED_NOW);
      expect(launched).toBe(1);
      expect(repo.createPendingSends).toHaveBeenCalledTimes(1);
      expect(repo.update).toHaveBeenCalledWith(
        'biz_cafe_1',
        'cmp_due_1',
        expect.objectContaining({
          status: 'sending',
          totalRecipients: 1,
        }),
      );
    });

    it('reconciles stranded campaigns: completes if no work left, re-enqueues if work remains (TNY-043)', async () => {
      const sendingFinished = makeCampaign({ id: 'cmp_finished', status: 'sending' });
      const sendingStranded = makeCampaign({ id: 'cmp_stranded', status: 'sending' });

      const repo = {
        listSendingCampaigns: vi.fn(async () => [sendingFinished, sendingStranded]),
        hasRemainingWork: vi.fn(async (_biz, id) => id === 'cmp_stranded'),
        updateSendProgress: vi.fn(async (_biz, _id, data) =>
          makeCampaign(data as Partial<Campaign>),
        ),
      } as unknown as CampaignsRepository;

      const worker = {
        enqueue: vi.fn(),
      };

      const s = new CampaignsService({
        repository: repo,
        worker: worker as unknown as CampaignSendingWorker,
        getTenantContext: () => tenantContext,
        now: () => FIXED_NOW,
        db: {} as unknown as PostgresJsDatabase<typeof schema>,
      });

      const reconciled = await s.reconcileStrandedCampaigns(FIXED_NOW);
      expect(reconciled).toBe(2);

      // Finished campaign marked completed
      expect(repo.updateSendProgress).toHaveBeenCalledWith(
        'biz_cafe_1',
        'cmp_finished',
        expect.objectContaining({ status: 'completed' }),
      );

      // Stranded campaign re-enqueued to worker
      expect(worker.enqueue).toHaveBeenCalledWith('biz_cafe_1', 'cmp_stranded');
    });
  });
});
