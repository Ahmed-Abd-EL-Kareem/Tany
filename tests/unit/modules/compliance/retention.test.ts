import { describe, it, expect, vi, beforeEach } from 'vitest';
import { calculateRetentionCutoff, RetentionService } from '@/modules/compliance/retention.js';
import { RetentionScheduler } from '@/jobs/retention.js';
import type { ComplianceRepository } from '@/modules/compliance/repository.js';
import type { ComplianceService } from '@/modules/compliance/service.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { CardsService } from '@/modules/cards/index.js';
import type { AuditService } from '@/modules/audit/index.js';
import { BadRequestError, NotFoundError } from '@/platform/errors.js';
import type { LegalHold, RetentionPolicy } from '@/db/schema/compliance.js';

describe('RetentionService & RetentionScheduler (Step 9.3)', () => {
  const referenceNow = new Date('2026-11-25T12:00:00.000Z');
  const businessId = 'biz_cafe_1';

  let mockRepo: {
    getRetentionPolicy: ReturnType<typeof vi.fn>;
    upsertRetentionPolicy: ReturnType<typeof vi.fn>;
    listActiveLegalHolds: ReturnType<typeof vi.fn>;
    createLegalHold: ReturnType<typeof vi.fn>;
    releaseLegalHold: ReturnType<typeof vi.fn>;
    listCustomerIdsWithPendingExport: ReturnType<typeof vi.fn>;
  };

  let mockComplianceService: {
    deleteCustomerData: ReturnType<typeof vi.fn>;
  };

  let mockCustomersService: {
    getCustomerById: ReturnType<typeof vi.fn>;
    listActiveCustomerCreatedDates: ReturnType<typeof vi.fn>;
  };

  let mockCardsService: {
    getLatestActivityByCustomer: ReturnType<typeof vi.fn>;
  };

  let mockAuditService: {
    purgeExpiredLogs: ReturnType<typeof vi.fn>;
    record: ReturnType<typeof vi.fn>;
  };

  let mockPurgeMessageLogs: ReturnType<typeof vi.fn>;
  let mockListBusinessIds: ReturnType<typeof vi.fn>;
  let service: RetentionService;

  beforeEach(() => {
    mockRepo = {
      getRetentionPolicy: vi.fn().mockResolvedValue(null),
      upsertRetentionPolicy: vi.fn().mockImplementation(async (data) => ({
        ...data,
        createdAt: referenceNow,
        updatedAt: referenceNow,
      })),
      listActiveLegalHolds: vi.fn().mockResolvedValue([]),
      createLegalHold: vi.fn().mockImplementation(async (data) => ({
        ...data,
        createdAt: referenceNow,
        updatedAt: referenceNow,
      })),
      releaseLegalHold: vi.fn(),
      listCustomerIdsWithPendingExport: vi.fn().mockResolvedValue([]),
    };

    mockComplianceService = {
      deleteCustomerData: vi.fn().mockResolvedValue({ deletedAt: referenceNow, cardIds: [] }),
    };

    mockCustomersService = {
      getCustomerById: vi.fn().mockResolvedValue({ id: 'cst_1', businessId, deletedAt: null }),
      listActiveCustomerCreatedDates: vi.fn().mockResolvedValue([]),
    };

    mockCardsService = {
      getLatestActivityByCustomer: vi.fn().mockResolvedValue(new Map<string, Date>()),
    };

    mockAuditService = {
      purgeExpiredLogs: vi.fn().mockResolvedValue(0),
      record: vi.fn().mockResolvedValue({}),
    };

    mockPurgeMessageLogs = vi.fn().mockResolvedValue(0);
    mockListBusinessIds = vi.fn().mockResolvedValue([businessId]);

    service = new RetentionService({
      repository: mockRepo as unknown as ComplianceRepository,
      complianceService: mockComplianceService as unknown as ComplianceService,
      customersService: mockCustomersService as unknown as CustomersService,
      cardsService: mockCardsService as unknown as CardsService,
      auditService: mockAuditService as unknown as AuditService,
      listBusinessIds: mockListBusinessIds as unknown as () => Promise<string[]>,
      purgeMessageLogs: mockPurgeMessageLogs as unknown as NonNullable<
        ConstructorParameters<typeof RetentionService>[0]
      >['purgeMessageLogs'],
      defaultInactiveCustomerDays: 365,
      defaultAuditLogDays: 180,
      defaultMessageLogDays: 90,
      batchSize: 50,
      idGenerator: (prefix) => `${prefix}_generated_1`,
      now: () => referenceNow,
    });
  });

  describe('calculateRetentionCutoff', () => {
    it('subtracts exact retention days in milliseconds from reference date', () => {
      const cutoff = calculateRetentionCutoff(new Date('2026-11-25T12:00:00.000Z'), 30);
      expect(cutoff.toISOString()).toBe('2026-10-26T12:00:00.000Z');

      const yearCutoff = calculateRetentionCutoff(new Date('2026-11-25T00:00:00.000Z'), 365);
      expect(yearCutoff.toISOString()).toBe('2025-11-25T00:00:00.000Z');
    });

    it('throws BadRequestError for invalid referenceDate, non-positive/non-integer days, or exceeding max days', () => {
      expect(() => calculateRetentionCutoff(new Date('invalid'), 30)).toThrow(BadRequestError);
      expect(() => calculateRetentionCutoff(referenceNow, 0)).toThrow(BadRequestError);
      expect(() => calculateRetentionCutoff(referenceNow, -10)).toThrow(BadRequestError);
      expect(() => calculateRetentionCutoff(referenceNow, 30.5)).toThrow(BadRequestError);
      expect(() => calculateRetentionCutoff(referenceNow, 100_000_000)).toThrow(BadRequestError);
    });
  });

  describe('policy configuration', () => {
    it('returns default policy when no business override exists and custom policy when present', async () => {
      const defaultPolicy = await service.getEffectivePolicy(businessId);
      expect(defaultPolicy).toEqual({
        inactiveCustomerDays: 365,
        auditLogDays: 180,
        messageLogDays: 90,
      });

      const custom: RetentionPolicy = {
        id: 'ret_1',
        businessId,
        inactiveCustomerDays: 90,
        auditLogDays: 60,
        messageLogDays: 30,
        updatedBy: 'usr_owner_1',
        createdAt: referenceNow,
        updatedAt: referenceNow,
      };
      mockRepo.getRetentionPolicy.mockResolvedValue(custom);

      const effective = await service.getEffectivePolicy(businessId);
      expect(effective).toEqual({
        inactiveCustomerDays: 90,
        auditLogDays: 60,
        messageLogDays: 30,
      });
    });

    it('validates retention bounds and updates policy on happy path in setBusinessRetentionPolicy', async () => {
      await expect(
        service.setBusinessRetentionPolicy(businessId, {
          inactiveCustomerDays: 15,
          auditLogDays: 180,
          messageLogDays: 90,
        }),
      ).rejects.toThrow(BadRequestError);

      await expect(
        service.setBusinessRetentionPolicy(businessId, {
          inactiveCustomerDays: 90,
          auditLogDays: 180,
          messageLogDays: 3,
        }),
      ).rejects.toThrow(BadRequestError);

      await expect(
        service.setBusinessRetentionPolicy(businessId, {
          inactiveCustomerDays: 40000,
          auditLogDays: 180,
          messageLogDays: 90,
        }),
      ).rejects.toThrow(BadRequestError);

      const saved = await service.setBusinessRetentionPolicy(businessId, {
        inactiveCustomerDays: 120,
        auditLogDays: 90,
        messageLogDays: 45,
        updatedBy: 'usr_owner_1',
      });

      expect(mockRepo.upsertRetentionPolicy).toHaveBeenCalledWith({
        id: 'ret_generated_1',
        businessId,
        inactiveCustomerDays: 120,
        auditLogDays: 90,
        messageLogDays: 45,
        updatedBy: 'usr_owner_1',
      });
      expect(saved.inactiveCustomerDays).toBe(120);
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'retention_policy.updated',
          actorId: 'usr_owner_1',
          businessId,
        }),
      );
    });
  });

  describe('selectInactiveCustomerIds (job selection)', () => {
    it('selects only customers whose latest card or creation activity is <= cutoff, sorted oldest-first', async () => {
      const cutoff = calculateRetentionCutoff(referenceNow, 365); // 2025-11-25T12:00:00.000Z

      mockCustomersService.listActiveCustomerCreatedDates.mockResolvedValue([
        { id: 'cst_old_no_cards', createdAt: new Date('2025-01-01T00:00:00.000Z') },
        { id: 'cst_old_card', createdAt: new Date('2025-02-01T00:00:00.000Z') },
        { id: 'cst_mixed_cards', createdAt: new Date('2024-01-01T00:00:00.000Z') },
        { id: 'cst_recent_no_cards', createdAt: new Date('2026-06-01T00:00:00.000Z') },
      ]);

      // Note: cst_mixed_cards has a recent visit in another program -> latest activity > cutoff
      mockCardsService.getLatestActivityByCustomer.mockResolvedValue(
        new Map<string, Date>([
          ['cst_old_card', new Date('2025-05-01T00:00:00.000Z')],
          ['cst_mixed_cards', new Date('2026-10-01T00:00:00.000Z')],
        ]),
      );

      const selected = await service.selectInactiveCustomerIds(businessId, cutoff, [], 10);
      expect(selected).toEqual(['cst_old_no_cards', 'cst_old_card']);
    });

    it('respects batch limit when more customers are eligible', async () => {
      const cutoff = calculateRetentionCutoff(referenceNow, 365);
      mockCustomersService.listActiveCustomerCreatedDates.mockResolvedValue([
        { id: 'cst_3', createdAt: new Date('2025-03-01T00:00:00.000Z') },
        { id: 'cst_1', createdAt: new Date('2025-01-01T00:00:00.000Z') },
        { id: 'cst_2', createdAt: new Date('2025-02-01T00:00:00.000Z') },
      ]);

      const selected = await service.selectInactiveCustomerIds(businessId, cutoff, [], 2);
      expect(selected).toEqual(['cst_1', 'cst_2']);
    });
  });

  describe('legal holds & cleanup execution', () => {
    it('skips ALL customer and log deletions when business is under an active business-wide legal hold', async () => {
      const businessHold: LegalHold = {
        id: 'lgh_biz_1',
        businessId,
        scope: 'business',
        customerId: null,
        reason: 'Pending tax & regulatory inquiry',
        placedBy: 'usr_superadmin',
        releasedAt: null,
        createdAt: referenceNow,
        updatedAt: referenceNow,
      };
      mockRepo.listActiveLegalHolds.mockResolvedValue([businessHold]);

      const result = await service.runCleanupForBusiness(businessId, referenceNow);

      expect(result).toEqual({
        businessId,
        skippedByBusinessLegalHold: true,
        customersDeleted: 0,
        auditLogsPurged: 0,
        messageLogsPurged: 0,
      });
      expect(mockCustomersService.listActiveCustomerCreatedDates).not.toHaveBeenCalled();
      expect(mockComplianceService.deleteCustomerData).not.toHaveBeenCalled();
      expect(mockAuditService.purgeExpiredLogs).not.toHaveBeenCalled();
      expect(mockPurgeMessageLogs).not.toHaveBeenCalled();
    });

    it('protects customers under customer-scoped legal hold and their logs while cleaning other eligible data', async () => {
      const customerHold: LegalHold = {
        id: 'lgh_cst_1',
        businessId,
        scope: 'customer',
        customerId: 'cst_held',
        reason: 'Active dispute',
        placedBy: 'usr_owner_1',
        releasedAt: null,
        createdAt: referenceNow,
        updatedAt: referenceNow,
      };
      mockRepo.listActiveLegalHolds.mockResolvedValue([customerHold]);
      mockRepo.listCustomerIdsWithPendingExport.mockResolvedValue(['cst_pending_export']);

      // Repository excludes cst_held and cst_pending_export via excludeCustomerIds; simulate returning only cst_eligible
      mockCustomersService.listActiveCustomerCreatedDates.mockImplementation(
        async (_bizId: string, excluded: string[]) => {
          const all = [
            { id: 'cst_held', createdAt: new Date('2024-01-01T00:00:00.000Z') },
            { id: 'cst_pending_export', createdAt: new Date('2024-01-01T00:00:00.000Z') },
            { id: 'cst_eligible', createdAt: new Date('2024-01-01T00:00:00.000Z') },
          ];
          return all.filter((c) => !excluded.includes(c.id));
        },
      );

      mockAuditService.purgeExpiredLogs.mockResolvedValue(4);
      mockPurgeMessageLogs.mockResolvedValue(7);

      const result = await service.runCleanupForBusiness(businessId, referenceNow);

      expect(result).toEqual({
        businessId,
        skippedByBusinessLegalHold: false,
        customersDeleted: 1,
        auditLogsPurged: 4,
        messageLogsPurged: 7,
      });

      expect(mockComplianceService.deleteCustomerData).toHaveBeenCalledTimes(1);
      expect(mockComplianceService.deleteCustomerData).toHaveBeenCalledWith(
        businessId,
        'cst_eligible',
        { requestId: 'ret_2026-11-25', actorId: null },
      );

      expect(mockAuditService.purgeExpiredLogs).toHaveBeenCalledWith(
        businessId,
        new Date('2026-05-29T12:00:00.000Z'), // referenceNow - 180 days
        { excludeTargets: ['cst_held'], limit: 50 },
      );
      expect(mockPurgeMessageLogs).toHaveBeenCalledWith(
        businessId,
        new Date('2026-08-27T12:00:00.000Z'), // referenceNow - 90 days
        { excludeCustomerIds: ['cst_held'], limit: 50 },
      );

      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'retention.cleanup_completed',
          target: businessId,
          actorId: null,
          businessId,
        }),
      );
    });

    it('validates legal hold creation and release errors', async () => {
      await expect(
        service.placeLegalHold({ businessId, scope: 'business', reason: '   ' }),
      ).rejects.toThrow(BadRequestError);

      await expect(
        service.placeLegalHold({ businessId, scope: 'customer', reason: 'Dispute' }),
      ).rejects.toThrow(BadRequestError);

      mockCustomersService.getCustomerById.mockResolvedValue(null);
      await expect(
        service.placeLegalHold({
          businessId,
          scope: 'customer',
          customerId: 'cst_missing',
          reason: 'Dispute',
        }),
      ).rejects.toThrow(NotFoundError);

      mockRepo.releaseLegalHold.mockResolvedValue(null);
      await expect(service.releaseLegalHold(businessId, 'lgh_missing')).rejects.toThrow(
        NotFoundError,
      );
    });

    it('places and releases business and customer legal holds on happy path with audit logs', async () => {
      const bizHold = await service.placeLegalHold({
        businessId,
        scope: 'business',
        reason: 'Regulatory audit',
        placedBy: 'usr_admin_1',
      });
      expect(bizHold.scope).toBe('business');
      expect(bizHold.customerId).toBeNull();

      const cstHold = await service.placeLegalHold({
        businessId,
        scope: 'customer',
        customerId: 'cst_1',
        reason: 'Dispute',
        placedBy: 'usr_owner_1',
      });
      expect(cstHold.scope).toBe('customer');
      expect(cstHold.customerId).toBe('cst_1');

      mockRepo.releaseLegalHold.mockResolvedValue({
        ...cstHold,
        releasedAt: referenceNow,
      });
      const released = await service.releaseLegalHold(businessId, cstHold.id, 'usr_owner_1');
      expect(released.releasedAt).toEqual(referenceNow);
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'legal_hold.released', target: cstHold.id }),
      );
    });

    it('continues cleaning remaining customers if one deletion fails, and skips audit log when zero items are cleaned', async () => {
      mockCustomersService.listActiveCustomerCreatedDates.mockResolvedValue([
        { id: 'cst_fail', createdAt: new Date('2024-01-01T00:00:00.000Z') },
        { id: 'cst_ok', createdAt: new Date('2024-02-01T00:00:00.000Z') },
      ]);

      mockComplianceService.deleteCustomerData
        .mockRejectedValueOnce(new Error('Transient failure'))
        .mockResolvedValueOnce({ deletedAt: referenceNow, cardIds: [] });

      const partial = await service.runCleanupForBusiness(businessId, referenceNow);
      expect(partial.customersDeleted).toBe(1);
      expect(mockComplianceService.deleteCustomerData).toHaveBeenCalledTimes(2);

      mockCustomersService.listActiveCustomerCreatedDates.mockResolvedValue([]);
      mockAuditService.record.mockClear();
      mockAuditService.purgeExpiredLogs.mockResolvedValue(0);
      mockPurgeMessageLogs.mockResolvedValue(0);

      const noop = await service.runCleanupForBusiness(businessId, referenceNow);
      expect(noop.customersDeleted).toBe(0);
      expect(mockAuditService.record).not.toHaveBeenCalled();
    });

    it('isolates per-business errors during runCleanupOnce', async () => {
      mockListBusinessIds.mockResolvedValue(['biz_fail', 'biz_ok']);
      mockRepo.listActiveLegalHolds
        .mockRejectedValueOnce(new Error('Transient DB error'))
        .mockResolvedValueOnce([]);
      mockAuditService.purgeExpiredLogs.mockResolvedValue(2);

      const summary = await service.runCleanupOnce(referenceNow);

      expect(summary.errors).toBe(1);
      expect(summary.businessesProcessed).toBe(1);
      expect(summary.totalAuditLogsPurged).toBe(2);
    });
  });

  describe('RetentionScheduler', () => {
    it('prevents concurrent overlapping runs and manages start/stop timer lifecycle', async () => {
      let resolveRun!: () => void;
      const blockingPromise = new Promise<void>((resolve) => {
        resolveRun = resolve;
      });

      const slowService = {
        runCleanupOnce: vi.fn().mockImplementation(async () => {
          await blockingPromise;
          return {
            executedAt: referenceNow.toISOString(),
            businessesProcessed: 1,
            businessesSkippedByLegalHold: 0,
            totalCustomersDeleted: 0,
            totalAuditLogsPurged: 0,
            totalMessageLogsPurged: 0,
            errors: 0,
          };
        }),
      } as unknown as RetentionService;

      const scheduler = new RetentionScheduler({
        service: slowService,
        intervalMs: 60000,
      });

      const firstRun = scheduler.runNow();
      expect(scheduler.isRunning()).toBe(true);
      const secondRun = await scheduler.runNow();
      expect(secondRun).toBeNull();
      expect(slowService.runCleanupOnce).toHaveBeenCalledTimes(1);

      resolveRun();
      const firstResult = await firstRun;
      expect(firstResult?.businessesProcessed).toBe(1);
      expect(scheduler.isRunning()).toBe(false);

      scheduler.start();
      expect(scheduler.isScheduled()).toBe(true);
      scheduler.stop();
      expect(scheduler.isScheduled()).toBe(false);

      const disabledScheduler = new RetentionScheduler({
        service: slowService,
        intervalMs: 0,
      });
      disabledScheduler.start();
      expect(disabledScheduler.isScheduled()).toBe(false);
    });
  });
});
