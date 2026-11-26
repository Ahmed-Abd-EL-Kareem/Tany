import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ComplianceService } from '@/modules/compliance/service.js';
import type { ComplianceRepository } from '@/modules/compliance/repository.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { CardsService } from '@/modules/cards/index.js';
import type { AuditService } from '@/modules/audit/index.js';
import { TypedEventBus } from '@/platform/events.js';
import { NotFoundError, ConflictError } from '@/platform/errors.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import type { Customer, ConsentHistoryEntry } from '@/db/schema/customers.js';
import type { Card } from '@/db/schema/cards.js';
import type { PrivacyRequest } from '@/db/schema/compliance.js';

describe('ComplianceService (Step 9.1)', () => {
  const fixedNow = new Date('2026-11-25T15:00:00.000Z');
  const cardPublicId = 'crd_0123456789abcdef0123456789abcdef0123';

  const ownerContext: TenantContext = {
    userId: 'usr_owner_1',
    businessId: 'biz_cafe_1',
    role: 'owner',
    branchIds: [],
  };

  const mockCustomer: Customer = {
    id: 'cst_1',
    businessId: 'biz_cafe_1',
    name: 'Nour Hassan',
    phone: '+201012345678',
    notes: 'Prefers oat milk',
    marketingConsent: true,
    consentAt: new Date('2026-11-01T10:00:00.000Z'),
    consentSource: 'public_join',
    privacyPolicyVersion: '2026-11-v1',
    consentTextVersion: '2026-11-v1',
    deletedAt: null,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-01T10:00:00.000Z'),
  };

  const mockCard: Card = {
    id: 'crd_1',
    businessId: 'biz_cafe_1',
    programId: 'prg_1',
    customerId: 'cst_1',
    publicId: cardPublicId,
    cardTokenHash: 'secret_hmac_token_hash_must_not_leak',
    stamps: 4,
    rewardsAvailable: 1,
    lastVisitAt: new Date('2026-11-20T12:00:00.000Z'),
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-20T12:00:00.000Z'),
  };

  const mockConsentEntry: ConsentHistoryEntry = {
    id: 'cns_1',
    businessId: 'biz_cafe_1',
    customerId: 'cst_1',
    consent: true,
    source: 'public_join',
    privacyPolicyVersion: '2026-11-v1',
    consentTextVersion: '2026-11-v1',
    ipAddress: '197.1.2.3',
    userAgent: 'Mozilla/5.0',
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
  };

  const mockPendingRequest: PrivacyRequest = {
    id: 'prv_1',
    businessId: 'biz_cafe_1',
    customerId: 'cst_1',
    cardPublicId,
    type: 'export',
    status: 'pending',
    source: 'public_card',
    reason: 'Need a copy of my data',
    requestedBy: null,
    handledBy: null,
    ipAddress: '197.1.2.3',
    completedAt: null,
    createdAt: new Date('2026-11-25T14:00:00.000Z'),
    updatedAt: new Date('2026-11-25T14:00:00.000Z'),
  };

  let mockRepo: {
    runInTransaction: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    findPendingByCustomerAndType: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
    listByCustomer: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateStatus: ReturnType<typeof vi.fn>;
    scrubIpAddressesForCustomer: ReturnType<typeof vi.fn>;
  };

  let mockCustomersService: {
    getCustomerById: ReturnType<typeof vi.fn>;
    getConsentHistory: ReturnType<typeof vi.fn>;
    anonymizeCustomer: ReturnType<typeof vi.fn>;
  };

  let mockCardsService: {
    getCardByPublicId: ReturnType<typeof vi.fn>;
    getCardsByCustomer: ReturnType<typeof vi.fn>;
  };

  let mockAuditService: {
    record: ReturnType<typeof vi.fn>;
  };

  let bus: TypedEventBus;
  let service: ComplianceService;

  beforeEach(() => {
    const fakeTx = { txMarker: true };
    mockRepo = {
      runInTransaction: vi.fn().mockImplementation(async (fn) => fn(fakeTx)),
      findById: vi.fn(),
      findPendingByCustomerAndType: vi.fn().mockResolvedValue(null),
      list: vi.fn(),
      listByCustomer: vi.fn().mockResolvedValue([mockPendingRequest]),
      create: vi.fn().mockImplementation(async (data) => ({
        ...data,
        createdAt: fixedNow,
        updatedAt: fixedNow,
      })),
      updateStatus: vi.fn(),
      scrubIpAddressesForCustomer: vi.fn().mockResolvedValue(undefined),
    };

    mockCustomersService = {
      getCustomerById: vi.fn().mockResolvedValue(mockCustomer),
      getConsentHistory: vi.fn().mockResolvedValue([mockConsentEntry]),
      anonymizeCustomer: vi.fn().mockResolvedValue({
        ...mockCustomer,
        name: 'Deleted Customer',
        phone: 'anon_1234567890abcdef',
        notes: null,
        marketingConsent: false,
        consentAt: null,
        consentSource: null,
        privacyPolicyVersion: null,
        consentTextVersion: null,
        deletedAt: fixedNow,
      }),
    };

    mockCardsService = {
      getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      getCardsByCustomer: vi.fn().mockResolvedValue([mockCard]),
    };

    mockAuditService = {
      record: vi.fn().mockResolvedValue({}),
    };

    bus = new TypedEventBus();

    service = new ComplianceService({
      repository: mockRepo as unknown as ComplianceRepository,
      customersService: mockCustomersService as unknown as CustomersService,
      cardsService: mockCardsService as unknown as CardsService,
      auditService: mockAuditService as unknown as AuditService,
      eventBus: bus,
      idGenerator: () => 'prv_generated_1',
      now: () => fixedNow,
    });
  });

  describe('submitPublicDataRequest', () => {
    it('creates a pending privacy request for a valid card publicId and records an audit log', async () => {
      const result = await service.submitPublicDataRequest(
        cardPublicId,
        { type: 'delete', reason: 'Closing account' },
        { ipAddress: '197.1.2.3' },
      );

      expect(result.id).toBe('prv_generated_1');
      expect(result.businessId).toBe('biz_cafe_1');
      expect(result.customerId).toBe('cst_1');
      expect(result.type).toBe('delete');
      expect(result.status).toBe('pending');
      expect(result.source).toBe('public_card');
      expect('ipAddress' in result).toBe(false);

      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'privacy_request.created',
          target: 'prv_generated_1',
          actorId: null,
          businessId: 'biz_cafe_1',
        }),
      );
    });

    it('throws NotFoundError when card publicId does not exist', async () => {
      mockCardsService.getCardByPublicId.mockResolvedValue(null);

      await expect(
        service.submitPublicDataRequest(cardPublicId, { type: 'export' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError when customer is already deleted', async () => {
      mockCustomersService.getCustomerById.mockResolvedValue({
        ...mockCustomer,
        deletedAt: fixedNow,
      });

      await expect(
        service.submitPublicDataRequest(cardPublicId, { type: 'export' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws ConflictError when a pending request of the same type already exists', async () => {
      mockRepo.findPendingByCustomerAndType.mockResolvedValue(mockPendingRequest);

      await expect(
        service.submitPublicDataRequest(cardPublicId, { type: 'export' }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('exportCustomerData', () => {
    it('returns strictly the requesting customer data and omits internal secrets and PII metadata', async () => {
      const exported = await service.exportCustomerData('biz_cafe_1', 'cst_1');

      expect(mockCustomersService.getCustomerById).toHaveBeenCalledWith('biz_cafe_1', 'cst_1');
      expect(mockCardsService.getCardsByCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_1');
      expect(mockCustomersService.getConsentHistory).toHaveBeenCalledWith('biz_cafe_1', 'cst_1');
      expect(mockRepo.listByCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_1');

      expect(exported.businessId).toBe('biz_cafe_1');
      expect(exported.customer.id).toBe('cst_1');
      expect(exported.customer.phone).toBe('+201012345678');
      expect(exported.cards).toHaveLength(1);
      expect(exported.cards[0].publicId).toBe(cardPublicId);
      expect('cardTokenHash' in exported.cards[0]).toBe(false);
      expect(exported.customer.privacyPolicyVersion).toBe('2026-11-v1');
      expect(exported.customer.consentTextVersion).toBe('2026-11-v1');
      expect(exported.consentHistory).toEqual([
        {
          id: 'cns_1',
          consent: true,
          source: 'public_join',
          privacyPolicyVersion: '2026-11-v1',
          consentTextVersion: '2026-11-v1',
          createdAt: mockConsentEntry.createdAt,
        },
      ]);
      expect('ipAddress' in exported.consentHistory[0]).toBe(false);
      expect(exported.privacyRequests).toHaveLength(1);
      expect('ipAddress' in exported.privacyRequests[0]).toBe(false);
    });

    it('throws NotFoundError for nonexistent or deleted customer', async () => {
      mockCustomersService.getCustomerById.mockResolvedValue(null);
      await expect(service.exportCustomerData('biz_cafe_1', 'cst_missing')).rejects.toThrow(
        NotFoundError,
      );

      mockCustomersService.getCustomerById.mockResolvedValue({
        ...mockCustomer,
        deletedAt: fixedNow,
      });
      await expect(service.exportCustomerData('biz_cafe_1', 'cst_1')).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('deleteCustomerData', () => {
    it('anonymizes customer and scrubs IPs inside a transaction, then emits customer.deleted', async () => {
      const emitSpy = vi.spyOn(bus, 'emit');

      const result = await service.deleteCustomerData('biz_cafe_1', 'cst_1', {
        requestId: 'prv_del_1',
        actorId: 'usr_owner_1',
      });

      expect(mockRepo.runInTransaction).toHaveBeenCalledTimes(1);
      expect(mockCustomersService.anonymizeCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_1', {
        txMarker: true,
      });
      expect(mockRepo.scrubIpAddressesForCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_1', {
        txMarker: true,
      });
      expect(result.cardIds).toEqual(['crd_1']);
      expect(result.deletedAt).toEqual(fixedNow);

      expect(emitSpy).toHaveBeenCalledWith('customer.deleted', {
        businessId: 'biz_cafe_1',
        customerId: 'cst_1',
        cardIds: ['crd_1'],
        requestId: 'prv_del_1',
        actorId: 'usr_owner_1',
        deletedAt: fixedNow.toISOString(),
      });
    });

    it('does not emit customer.deleted if the transaction fails', async () => {
      mockCustomersService.anonymizeCustomer.mockRejectedValue(
        new ConflictError('Already deleted'),
      );
      const emitSpy = vi.spyOn(bus, 'emit');

      await expect(service.deleteCustomerData('biz_cafe_1', 'cst_1')).rejects.toThrow(
        ConflictError,
      );
      expect(emitSpy).not.toHaveBeenCalled();
    });
  });

  describe('handleRequest', () => {
    it('approves a pending export request, returns customer JSON export, and marks completed', async () => {
      mockRepo.findById.mockResolvedValue(mockPendingRequest);
      mockRepo.updateStatus
        .mockResolvedValueOnce({
          ...mockPendingRequest,
          status: 'processing',
          handledBy: 'usr_owner_1',
        })
        .mockResolvedValueOnce({
          ...mockPendingRequest,
          status: 'completed',
          handledBy: 'usr_owner_1',
          completedAt: fixedNow,
        });

      const result = await service.handleRequest(ownerContext, {
        requestId: 'prv_1',
        action: 'approve',
      });

      expect(result.request.status).toBe('completed');
      expect(result.exportData?.customer.id).toBe('cst_1');
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'customer.exported',
          target: 'cst_1',
          actorId: 'usr_owner_1',
          businessId: 'biz_cafe_1',
        }),
      );
    });

    it('approves a pending delete request atomically, emits customer.deleted, and marks completed', async () => {
      const pendingDelete: PrivacyRequest = {
        ...mockPendingRequest,
        id: 'prv_del_1',
        type: 'delete',
      };
      mockRepo.findById.mockResolvedValue(pendingDelete);
      mockRepo.updateStatus
        .mockResolvedValueOnce({ ...pendingDelete, status: 'processing', handledBy: 'usr_owner_1' })
        .mockResolvedValueOnce({
          ...pendingDelete,
          status: 'completed',
          handledBy: 'usr_owner_1',
          completedAt: fixedNow,
        });

      const emitSpy = vi.spyOn(bus, 'emit');

      const result = await service.handleRequest(ownerContext, {
        requestId: 'prv_del_1',
        action: 'approve',
      });

      expect(result.request.status).toBe('completed');
      expect(result.exportData).toBeUndefined();
      expect(mockCustomersService.anonymizeCustomer).toHaveBeenCalledWith('biz_cafe_1', 'cst_1', {
        txMarker: true,
      });
      expect(emitSpy).toHaveBeenCalledWith(
        'customer.deleted',
        expect.objectContaining({
          businessId: 'biz_cafe_1',
          customerId: 'cst_1',
          requestId: 'prv_del_1',
        }),
      );
    });

    it('reverts claim back to pending if atomic deletion transaction fails', async () => {
      const pendingDelete: PrivacyRequest = {
        ...mockPendingRequest,
        id: 'prv_del_1',
        type: 'delete',
      };
      mockRepo.findById.mockResolvedValue(pendingDelete);
      mockRepo.updateStatus
        .mockResolvedValueOnce({ ...pendingDelete, status: 'processing', handledBy: 'usr_owner_1' })
        .mockResolvedValueOnce({ ...pendingDelete, status: 'pending', handledBy: null });
      mockCustomersService.anonymizeCustomer.mockRejectedValue(new Error('DB transient error'));

      await expect(
        service.handleRequest(ownerContext, { requestId: 'prv_del_1', action: 'approve' }),
      ).rejects.toThrow('DB transient error');

      expect(mockRepo.updateStatus).toHaveBeenNthCalledWith(
        2,
        'biz_cafe_1',
        'prv_del_1',
        { status: 'pending', handledBy: null },
        ['processing'],
      );
    });

    it('throws ConflictError if concurrent claim or reject loses the atomic update race', async () => {
      mockRepo.findById.mockResolvedValue(mockPendingRequest);
      mockRepo.updateStatus.mockResolvedValueOnce(null);

      await expect(
        service.handleRequest(ownerContext, { requestId: 'prv_1', action: 'approve' }),
      ).rejects.toThrow(ConflictError);

      mockRepo.updateStatus.mockResolvedValueOnce(null);
      await expect(
        service.handleRequest(ownerContext, { requestId: 'prv_1', action: 'reject' }),
      ).rejects.toThrow(ConflictError);
    });

    it('rejects a pending privacy request without deleting customer data', async () => {
      mockRepo.findById.mockResolvedValue(mockPendingRequest);
      mockRepo.updateStatus.mockResolvedValue({
        ...mockPendingRequest,
        status: 'rejected',
        handledBy: 'usr_owner_1',
        reason: 'Identity could not be verified',
        completedAt: fixedNow,
      });

      const emitSpy = vi.spyOn(bus, 'emit');
      const result = await service.handleRequest(ownerContext, {
        requestId: 'prv_1',
        action: 'reject',
        note: 'Identity could not be verified',
      });

      expect(result.request.status).toBe('rejected');
      expect(mockCustomersService.anonymizeCustomer).not.toHaveBeenCalled();
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('executes direct owner-initiated export and atomic deletion', async () => {
      const exportResult = await service.handleRequest(ownerContext, {
        customerId: 'cst_1',
        type: 'export',
        reason: 'Walk-in copy request',
      });
      expect(exportResult.request.source).toBe('owner');
      expect(exportResult.request.status).toBe('completed');
      expect(exportResult.exportData?.customer.id).toBe('cst_1');

      const emitSpy = vi.spyOn(bus, 'emit');
      const deleteResult = await service.handleRequest(ownerContext, {
        customerId: 'cst_1',
        type: 'delete',
        reason: 'In-person erasure request',
      });

      expect(deleteResult.request.status).toBe('completed');
      expect(deleteResult.request.source).toBe('owner');
      expect(emitSpy).toHaveBeenCalledWith(
        'customer.deleted',
        expect.objectContaining({ customerId: 'cst_1', actorId: 'usr_owner_1' }),
      );
    });

    it('propagates NotFoundError and ConflictError cleanly on direct owner delete without persisting raw error', async () => {
      mockCustomersService.anonymizeCustomer.mockRejectedValueOnce(
        new NotFoundError('Customer not found'),
      );
      await expect(
        service.handleRequest(ownerContext, { customerId: 'cst_missing', type: 'delete' }),
      ).rejects.toThrow(NotFoundError);
      expect(mockRepo.create).not.toHaveBeenCalled();

      mockCustomersService.anonymizeCustomer.mockRejectedValueOnce(
        new ConflictError('Customer is already deleted'),
      );
      await expect(
        service.handleRequest(ownerContext, { customerId: 'cst_1', type: 'delete' }),
      ).rejects.toThrow(ConflictError);
      expect(mockRepo.create).not.toHaveBeenCalled();
    });

    it('enforces tenant isolation and conflict checks on existing requests', async () => {
      mockRepo.findById.mockResolvedValue(null);
      await expect(
        service.handleRequest(
          { ...ownerContext, businessId: 'biz_other' },
          { requestId: 'prv_1', action: 'approve' },
        ),
      ).rejects.toThrow(NotFoundError);

      mockRepo.findById.mockResolvedValue({ ...mockPendingRequest, status: 'completed' });
      await expect(
        service.handleRequest(ownerContext, { requestId: 'prv_1', action: 'approve' }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('listRequests', () => {
    it('returns paginated requests for the active business', async () => {
      mockRepo.list.mockResolvedValue({ items: [mockPendingRequest], total: 1 });

      const result = await service.listRequests('biz_cafe_1', {
        page: 1,
        limit: 20,
        status: 'pending',
      });

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(mockRepo.list).toHaveBeenCalledWith('biz_cafe_1', {
        page: 1,
        limit: 20,
        status: 'pending',
      });
    });
  });
});
