import { generatePrefixedId } from '@/platform/ids.js';
import { NotFoundError, ConflictError } from '@/platform/errors.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import {
  customersService as defaultCustomersService,
  type CustomersService,
  type CustomersDbExecutor,
} from '@/modules/customers/index.js';
import { cardsService as defaultCardsService, type CardsService } from '@/modules/cards/index.js';
import { auditService as defaultAuditService, type AuditService } from '@/modules/audit/index.js';
import type { PrivacyRequest } from '@/db/schema/compliance.js';
import {
  complianceRepository,
  type ComplianceRepository,
  type ComplianceDbExecutor,
} from './repository.js';
import type {
  PublicDataRequestBody,
  ListPrivacyRequestsQuery,
  HandlePrivacyRequestBody,
  HandleExistingPrivacyRequestBody,
  CreateDirectPrivacyRequestBody,
  PrivacyRequestDto,
  CustomerExportData,
} from './schemas.js';

export interface ComplianceServiceDependencies {
  repository?: ComplianceRepository;
  customersService?: CustomersService;
  cardsService?: CardsService;
  auditService?: AuditService;
  eventBus?: TypedEventBus;
  idGenerator?: () => string;
  now?: () => Date;
}

export interface DeleteCustomerDataOptions {
  requestId?: string;
  actorId?: string | null;
  completeExistingRequest?: {
    id: string;
    reason: string | null;
  };
  createCompletedRequest?: {
    id: string;
    reason: string | null;
    requestedBy: string;
  };
}

export function toPrivacyRequestDto(row: PrivacyRequest): PrivacyRequestDto {
  return {
    id: row.id,
    businessId: row.businessId,
    customerId: row.customerId,
    cardPublicId: row.cardPublicId,
    type: row.type,
    status: row.status,
    source: row.source,
    reason: row.reason,
    requestedBy: row.requestedBy,
    handledBy: row.handledBy,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ComplianceService {
  private repository: ComplianceRepository;
  private customersService: CustomersService;
  private cardsService: CardsService;
  private auditService: AuditService;
  private eventBus: TypedEventBus;
  private idGenerator: () => string;
  private now: () => Date;

  constructor(deps: ComplianceServiceDependencies = {}) {
    this.repository = deps.repository ?? complianceRepository;
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.cardsService = deps.cardsService ?? defaultCardsService;
    this.auditService = deps.auditService ?? defaultAuditService;
    this.eventBus = deps.eventBus ?? defaultEventBus;
    this.idGenerator = deps.idGenerator ?? (() => generatePrefixedId('prv'));
    this.now = deps.now ?? (() => new Date());
  }

  async submitPublicDataRequest(
    publicId: string,
    input: PublicDataRequestBody,
    meta: { ipAddress?: string } = {},
  ): Promise<PrivacyRequestDto> {
    const card = await this.cardsService.getCardByPublicId(publicId);
    if (!card) {
      throw new NotFoundError('Card not found');
    }

    const customer = await this.customersService.getCustomerById(card.businessId, card.customerId);
    if (!customer || customer.deletedAt) {
      throw new NotFoundError('Customer not found');
    }

    const existingPending = await this.repository.findPendingByCustomerAndType(
      card.businessId,
      customer.id,
      input.type,
    );
    if (existingPending) {
      throw new ConflictError(
        `A pending ${input.type} request already exists for this customer`,
      );
    }

    const created = await this.repository.create({
      id: this.idGenerator(),
      businessId: card.businessId,
      customerId: customer.id,
      cardPublicId: card.publicId,
      type: input.type,
      status: 'pending',
      source: 'public_card',
      reason: input.reason ?? null,
      requestedBy: null,
      handledBy: null,
      ipAddress: meta.ipAddress ?? null,
      completedAt: null,
    });

    await this.auditService.record({
      action: 'privacy_request.created',
      target: created.id,
      actorId: null,
      businessId: card.businessId,
      metadata: {
        customerId: customer.id,
        type: input.type,
        source: 'public_card',
      },
    });

    return toPrivacyRequestDto(created);
  }

  async listRequests(
    businessId: string,
    query: ListPrivacyRequestsQuery,
  ): Promise<{ items: PrivacyRequestDto[]; total: number; page: number; limit: number }> {
    const { items, total } = await this.repository.list(businessId, query);
    return {
      items: items.map(toPrivacyRequestDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async exportCustomerData(businessId: string, customerId: string): Promise<CustomerExportData> {
    const customer = await this.customersService.getCustomerById(businessId, customerId);
    if (!customer || customer.deletedAt) {
      throw new NotFoundError('Customer not found');
    }

    const [cards, consentHistory, privacyRequests] = await Promise.all([
      this.cardsService.getCardsByCustomer(businessId, customerId),
      this.customersService.getConsentHistory(businessId, customerId),
      this.repository.listByCustomer(businessId, customerId),
    ]);

    return {
      exportedAt: this.now().toISOString(),
      businessId,
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        marketingConsent: customer.marketingConsent,
        consentAt: customer.consentAt,
        consentSource: customer.consentSource,
        privacyPolicyVersion: customer.privacyPolicyVersion,
        consentTextVersion: customer.consentTextVersion,
        createdAt: customer.createdAt,
        updatedAt: customer.updatedAt,
      },
      cards: cards.map((card) => ({
        id: card.id,
        publicId: card.publicId,
        programId: card.programId,
        stamps: card.stamps,
        rewardsAvailable: card.rewardsAvailable,
        lastVisitAt: card.lastVisitAt,
        createdAt: card.createdAt,
        updatedAt: card.updatedAt,
      })),
      consentHistory: consentHistory.map((entry) => ({
        id: entry.id,
        consent: entry.consent,
        source: entry.source,
        privacyPolicyVersion: entry.privacyPolicyVersion,
        consentTextVersion: entry.consentTextVersion,
        createdAt: entry.createdAt,
      })),
      privacyRequests: privacyRequests.map((req) => ({
        id: req.id,
        type: req.type,
        status: req.status,
        source: req.source,
        reason: req.reason,
        createdAt: req.createdAt,
        completedAt: req.completedAt,
      })),
    };
  }

  async deleteCustomerData(
    businessId: string,
    customerId: string,
    options: DeleteCustomerDataOptions = {},
  ): Promise<{ deletedAt: Date; cardIds: string[]; request?: PrivacyRequest }> {
    const cards = await this.cardsService.getCardsByCustomer(businessId, customerId);
    const cardIds = cards.map((card) => card.id);

    const { deletedAt, request } = await this.repository.runInTransaction(
      async (tx: ComplianceDbExecutor) => {
        const anonymized = await this.customersService.anonymizeCustomer(
          businessId,
          customerId,
          tx as CustomersDbExecutor,
        );
        await this.repository.scrubIpAddressesForCustomer(businessId, customerId, tx);

        const completionTimestamp = anonymized.deletedAt ?? this.now();
        let updatedRequest: PrivacyRequest | undefined;

        if (options.completeExistingRequest) {
          const completed = await this.repository.updateStatus(
            businessId,
            options.completeExistingRequest.id,
            {
              status: 'completed',
              handledBy: options.actorId ?? null,
              reason: options.completeExistingRequest.reason,
              completedAt: completionTimestamp,
            },
            undefined,
            tx,
          );
          if (completed) {
            updatedRequest = completed;
          }
        } else if (options.createCompletedRequest) {
          updatedRequest = await this.repository.create(
            {
              id: options.createCompletedRequest.id,
              businessId,
              customerId,
              cardPublicId: null,
              type: 'delete',
              status: 'completed',
              source: 'owner',
              reason: options.createCompletedRequest.reason,
              requestedBy: options.createCompletedRequest.requestedBy,
              handledBy: options.actorId ?? options.createCompletedRequest.requestedBy,
              ipAddress: null,
              completedAt: completionTimestamp,
            },
            tx,
          );
        }

        return { deletedAt: completionTimestamp, request: updatedRequest };
      },
    );

    // Emit event only after the atomic DB transaction has committed
    await this.eventBus.emit('customer.deleted', {
      businessId,
      customerId,
      cardIds,
      requestId: options.requestId ?? request?.id,
      actorId: options.actorId,
      deletedAt: deletedAt.toISOString(),
    });

    return { deletedAt, cardIds, request };
  }

  async handleRequest(
    context: TenantContext,
    body: HandlePrivacyRequestBody,
  ): Promise<{ request: PrivacyRequestDto; exportData?: CustomerExportData }> {
    if ('requestId' in body) {
      return this.handleExistingRequest(context, body);
    }

    return this.handleDirectOwnerRequest(context, body);
  }

  private async handleExistingRequest(
    context: TenantContext,
    body: HandleExistingPrivacyRequestBody,
  ): Promise<{ request: PrivacyRequestDto; exportData?: CustomerExportData }> {
    const existing = await this.repository.findById(context.businessId, body.requestId);
    if (!existing) {
      throw new NotFoundError('Privacy request not found');
    }

    if (existing.status !== 'pending') {
      throw new ConflictError('Privacy request has already been processed or finalized');
    }

    if (body.action === 'reject') {
      const rejected = await this.repository.updateStatus(
        context.businessId,
        existing.id,
        {
          status: 'rejected',
          handledBy: context.userId,
          reason: body.note ?? existing.reason,
          completedAt: this.now(),
        },
        ['pending'],
      );

      if (!rejected) {
        throw new ConflictError('Privacy request has already been processed or finalized');
      }

      await this.auditService.record({
        action: 'privacy_request.rejected',
        target: rejected.id,
        actorId: context.userId,
        businessId: context.businessId,
        metadata: {
          customerId: rejected.customerId,
          type: rejected.type,
        },
      });

      return { request: toPrivacyRequestDto(rejected) };
    }

    // Atomically claim the pending request to prevent concurrent double-processing
    const claimed = await this.repository.updateStatus(
      context.businessId,
      existing.id,
      {
        status: 'processing',
        handledBy: context.userId,
      },
      ['pending'],
    );

    if (!claimed) {
      throw new ConflictError('Privacy request is already being processed or finalized');
    }

    try {
      if (claimed.type === 'export') {
        const exportData = await this.exportCustomerData(context.businessId, claimed.customerId);
        const completed = await this.repository.updateStatus(context.businessId, claimed.id, {
          status: 'completed',
          handledBy: context.userId,
          reason: body.note ?? claimed.reason,
          completedAt: this.now(),
        });

        await this.auditService.record({
          action: 'customer.exported',
          target: claimed.customerId,
          actorId: context.userId,
          businessId: context.businessId,
          metadata: {
            requestId: claimed.id,
          },
        });

        return {
          request: toPrivacyRequestDto(completed ?? claimed),
          exportData,
        };
      }

      const { request } = await this.deleteCustomerData(context.businessId, claimed.customerId, {
        requestId: claimed.id,
        actorId: context.userId,
        completeExistingRequest: {
          id: claimed.id,
          reason: body.note ?? claimed.reason,
        },
      });

      return {
        request: toPrivacyRequestDto(request ?? claimed),
      };
    } catch (error) {
      // Safe because deleteCustomerData is atomic: if it threw, the DB transaction rolled back
      await this.repository.updateStatus(
        context.businessId,
        claimed.id,
        {
          status: 'pending',
          handledBy: null,
        },
        ['processing'],
      );
      throw error;
    }
  }

  private async handleDirectOwnerRequest(
    context: TenantContext,
    body: CreateDirectPrivacyRequestBody,
  ): Promise<{ request: PrivacyRequestDto; exportData?: CustomerExportData }> {
    if (body.type === 'export') {
      const exportData = await this.exportCustomerData(context.businessId, body.customerId);
      const completedAt = this.now();

      const request = await this.repository.create({
        id: this.idGenerator(),
        businessId: context.businessId,
        customerId: body.customerId,
        cardPublicId: null,
        type: 'export',
        status: 'completed',
        source: 'owner',
        reason: body.reason ?? null,
        requestedBy: context.userId,
        handledBy: context.userId,
        ipAddress: null,
        completedAt,
      });

      await this.auditService.record({
        action: 'customer.exported',
        target: body.customerId,
        actorId: context.userId,
        businessId: context.businessId,
        metadata: {
          requestId: request.id,
          source: 'owner',
        },
      });

      return { request: toPrivacyRequestDto(request), exportData };
    }

    const requestId = this.idGenerator();
    const { request } = await this.deleteCustomerData(context.businessId, body.customerId, {
      requestId,
      actorId: context.userId,
      createCompletedRequest: {
        id: requestId,
        reason: body.reason ?? null,
        requestedBy: context.userId,
      },
    });

    if (!request) {
      throw new ConflictError('Failed to record completed deletion request');
    }

    return { request: toPrivacyRequestDto(request) };
  }
}

export const complianceService = new ComplianceService();
