import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { BadRequestError, NotFoundError } from '@/platform/errors.js';
import { generatePrefixedId } from '@/platform/ids.js';
import {
  customersService as defaultCustomersService,
  type CustomersService,
} from '@/modules/customers/index.js';
import { cardsService as defaultCardsService, type CardsService } from '@/modules/cards/index.js';
import { auditService as defaultAuditService, type AuditService } from '@/modules/audit/index.js';
import type { LegalHold, LegalHoldScope, RetentionPolicy } from '@/db/schema/compliance.js';
import { complianceRepository, type ComplianceRepository } from './repository.js';
import {
  complianceService as defaultComplianceService,
  type ComplianceService,
} from './service.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const MAX_RETENTION_DAYS = 36500; // 100 years upper bound prevents JS Date overflow

export interface EffectiveRetentionPolicy {
  inactiveCustomerDays: number;
  auditLogDays: number;
  messageLogDays: number;
}

export interface BusinessRetentionResult {
  businessId: string;
  skippedByBusinessLegalHold: boolean;
  customersDeleted: number;
  auditLogsPurged: number;
  messageLogsPurged: number;
}

export interface RetentionRunSummary {
  executedAt: string;
  businessesProcessed: number;
  businessesSkippedByLegalHold: number;
  totalCustomersDeleted: number;
  totalAuditLogsPurged: number;
  totalMessageLogsPurged: number;
  errors: number;
}

export type MessageLogPurger = (
  businessId: string,
  cutoffDate: Date,
  options: { excludeCustomerIds?: string[]; limit?: number },
) => Promise<number>;

export interface RetentionServiceDependencies {
  repository?: ComplianceRepository;
  complianceService?: ComplianceService;
  customersService?: CustomersService;
  cardsService?: CardsService;
  auditService?: AuditService;
  listBusinessIds?: () => Promise<string[]>;
  purgeMessageLogs?: MessageLogPurger;
  defaultInactiveCustomerDays?: number;
  defaultAuditLogDays?: number;
  defaultMessageLogDays?: number;
  batchSize?: number;
  idGenerator?: (prefix: string) => string;
  now?: () => Date;
}

/**
 * Computes the UTC retention cutoff timestamp (`referenceDate - retentionDays`).
 */
export function calculateRetentionCutoff(referenceDate: Date, retentionDays: number): Date {
  if (!(referenceDate instanceof Date) || Number.isNaN(referenceDate.getTime())) {
    throw new BadRequestError('Invalid reference date for retention calculation');
  }
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > MAX_RETENTION_DAYS) {
    throw new BadRequestError(
      `Retention days must be an integer between 1 and ${MAX_RETENTION_DAYS}`,
    );
  }

  const cutoff = new Date(referenceDate.getTime() - retentionDays * MS_PER_DAY);
  if (Number.isNaN(cutoff.getTime())) {
    throw new BadRequestError('Retention cutoff calculation overflowed valid Date range');
  }

  return cutoff;
}

export class RetentionService {
  private repository: ComplianceRepository;
  private complianceService: ComplianceService;
  private customersService: CustomersService;
  private cardsService: CardsService;
  private auditService: AuditService;
  private listBusinessIds?: () => Promise<string[]>;
  private purgeMessageLogs?: MessageLogPurger;
  private defaultInactiveCustomerDays: number;
  private defaultAuditLogDays: number;
  private defaultMessageLogDays: number;
  private batchSize: number;
  private idGenerator: (prefix: string) => string;
  private now: () => Date;

  constructor(deps: RetentionServiceDependencies = {}) {
    this.repository = deps.repository ?? complianceRepository;
    this.complianceService = deps.complianceService ?? defaultComplianceService;
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.cardsService = deps.cardsService ?? defaultCardsService;
    this.auditService = deps.auditService ?? defaultAuditService;
    this.listBusinessIds = deps.listBusinessIds;
    this.purgeMessageLogs = deps.purgeMessageLogs;
    this.defaultInactiveCustomerDays =
      deps.defaultInactiveCustomerDays ?? config.RETENTION_INACTIVE_CUSTOMER_DAYS;
    this.defaultAuditLogDays = deps.defaultAuditLogDays ?? config.RETENTION_AUDIT_LOG_DAYS;
    this.defaultMessageLogDays = deps.defaultMessageLogDays ?? config.RETENTION_MESSAGE_LOG_DAYS;
    this.batchSize = deps.batchSize ?? config.RETENTION_BATCH_SIZE;
    this.idGenerator = deps.idGenerator ?? generatePrefixedId;
    this.now = deps.now ?? (() => new Date());
  }

  async getEffectivePolicy(businessId: string): Promise<EffectiveRetentionPolicy> {
    const custom = await this.repository.getRetentionPolicy(businessId);
    if (!custom) {
      return {
        inactiveCustomerDays: this.defaultInactiveCustomerDays,
        auditLogDays: this.defaultAuditLogDays,
        messageLogDays: this.defaultMessageLogDays,
      };
    }

    return {
      inactiveCustomerDays: custom.inactiveCustomerDays,
      auditLogDays: custom.auditLogDays,
      messageLogDays: custom.messageLogDays,
    };
  }

  async setBusinessRetentionPolicy(
    businessId: string,
    input: EffectiveRetentionPolicy & { updatedBy?: string },
  ): Promise<RetentionPolicy> {
    if (
      !Number.isInteger(input.inactiveCustomerDays) ||
      input.inactiveCustomerDays < 30 ||
      input.inactiveCustomerDays > MAX_RETENTION_DAYS ||
      !Number.isInteger(input.auditLogDays) ||
      input.auditLogDays < 30 ||
      input.auditLogDays > MAX_RETENTION_DAYS ||
      !Number.isInteger(input.messageLogDays) ||
      input.messageLogDays < 7 ||
      input.messageLogDays > MAX_RETENTION_DAYS
    ) {
      throw new BadRequestError(
        `Retention periods must be within bounds (customers: 30-${MAX_RETENTION_DAYS}d, audit logs: 30-${MAX_RETENTION_DAYS}d, message logs: 7-${MAX_RETENTION_DAYS}d)`,
      );
    }

    const policy = await this.repository.upsertRetentionPolicy({
      id: this.idGenerator('ret'),
      businessId,
      inactiveCustomerDays: input.inactiveCustomerDays,
      auditLogDays: input.auditLogDays,
      messageLogDays: input.messageLogDays,
      updatedBy: input.updatedBy ?? null,
    });

    await this.auditService.record({
      action: 'retention_policy.updated',
      target: policy.id,
      actorId: input.updatedBy ?? null,
      businessId,
      metadata: {
        inactiveCustomerDays: policy.inactiveCustomerDays,
        auditLogDays: policy.auditLogDays,
        messageLogDays: policy.messageLogDays,
      },
    });

    return policy;
  }

  async placeLegalHold(input: {
    businessId: string;
    scope: LegalHoldScope;
    customerId?: string;
    reason: string;
    placedBy?: string;
  }): Promise<LegalHold> {
    const trimmedReason = input.reason.trim();
    if (trimmedReason.length === 0) {
      throw new BadRequestError('Legal hold reason is required');
    }

    if (input.scope === 'customer') {
      if (!input.customerId || input.customerId.trim().length === 0) {
        throw new BadRequestError('customerId is required for customer-scoped legal holds');
      }
      const customer = await this.customersService.getCustomerById(
        input.businessId,
        input.customerId,
      );
      if (!customer) {
        throw new NotFoundError('Customer not found');
      }
    }

    const hold = await this.repository.createLegalHold({
      id: this.idGenerator('lgh'),
      businessId: input.businessId,
      scope: input.scope,
      customerId: input.scope === 'customer' ? input.customerId! : null,
      reason: trimmedReason,
      placedBy: input.placedBy ?? null,
      releasedAt: null,
    });

    await this.auditService.record({
      action: 'legal_hold.placed',
      target: hold.id,
      actorId: input.placedBy ?? null,
      businessId: input.businessId,
      metadata: {
        scope: hold.scope,
        customerId: hold.customerId,
      },
    });

    return hold;
  }

  async releaseLegalHold(
    businessId: string,
    holdId: string,
    releasedBy?: string,
  ): Promise<LegalHold> {
    const released = await this.repository.releaseLegalHold(businessId, holdId);
    if (!released) {
      throw new NotFoundError('Active legal hold not found');
    }

    await this.auditService.record({
      action: 'legal_hold.released',
      target: released.id,
      actorId: releasedBy ?? null,
      businessId,
      metadata: {
        scope: released.scope,
        customerId: released.customerId,
      },
    });

    return released;
  }

  async selectInactiveCustomerIds(
    businessId: string,
    cutoffDate: Date,
    excludeCustomerIds: string[] = [],
    limit: number = this.batchSize,
  ): Promise<string[]> {
    const [activeCustomers, latestCardActivity] = await Promise.all([
      this.customersService.listActiveCustomerCreatedDates(businessId, excludeCustomerIds),
      this.cardsService.getLatestActivityByCustomer(businessId),
    ]);

    const cutoffMs = cutoffDate.getTime();
    const eligible: Array<{ id: string; lastActivityMs: number }> = [];

    for (const customer of activeCustomers) {
      const lastActivity = latestCardActivity.get(customer.id) ?? customer.createdAt;
      const lastActivityMs = lastActivity.getTime();
      if (lastActivityMs <= cutoffMs) {
        eligible.push({ id: customer.id, lastActivityMs });
      }
    }

    eligible.sort((a, b) => a.lastActivityMs - b.lastActivityMs);
    return eligible.slice(0, limit).map((item) => item.id);
  }

  async runCleanupForBusiness(
    businessId: string,
    referenceDate: Date = this.now(),
  ): Promise<BusinessRetentionResult> {
    const activeHolds = await this.repository.listActiveLegalHolds(businessId);
    if (activeHolds.some((hold) => hold.scope === 'business')) {
      return {
        businessId,
        skippedByBusinessLegalHold: true,
        customersDeleted: 0,
        auditLogsPurged: 0,
        messageLogsPurged: 0,
      };
    }

    const heldCustomerIds = Array.from(
      new Set(
        activeHolds
          .filter((hold) => hold.scope === 'customer' && hold.customerId)
          .map((hold) => hold.customerId!),
      ),
    );
    const pendingExportIds = await this.repository.listCustomerIdsWithPendingExport(businessId);
    const excludedCustomerIds = Array.from(new Set([...heldCustomerIds, ...pendingExportIds]));

    const policy = await this.getEffectivePolicy(businessId);
    const customerCutoff = calculateRetentionCutoff(referenceDate, policy.inactiveCustomerDays);
    const auditCutoff = calculateRetentionCutoff(referenceDate, policy.auditLogDays);
    const messageCutoff = calculateRetentionCutoff(referenceDate, policy.messageLogDays);

    const inactiveCustomerIds = await this.selectInactiveCustomerIds(
      businessId,
      customerCutoff,
      excludedCustomerIds,
      this.batchSize,
    );

    let customersDeleted = 0;
    for (const customerId of inactiveCustomerIds) {
      try {
        await this.complianceService.deleteCustomerData(businessId, customerId, {
          requestId: `ret_${referenceDate.toISOString().slice(0, 10)}`,
          actorId: null,
        });
        customersDeleted += 1;
      } catch (err) {
        logger.warn(
          { err, businessId, customerId },
          'Failed to anonymize inactive customer during retention cleanup',
        );
      }
    }

    const auditLogsPurged = await this.auditService.purgeExpiredLogs(businessId, auditCutoff, {
      excludeTargets: heldCustomerIds,
      limit: this.batchSize,
    });

    const messageLogsPurged = this.purgeMessageLogs
      ? await this.purgeMessageLogs(businessId, messageCutoff, {
          excludeCustomerIds: heldCustomerIds,
          limit: this.batchSize,
        })
      : 0;

    if (customersDeleted > 0 || auditLogsPurged > 0 || messageLogsPurged > 0) {
      await this.auditService.record({
        action: 'retention.cleanup_completed',
        target: businessId,
        actorId: null,
        businessId,
        metadata: {
          customersDeleted,
          auditLogsPurged,
          messageLogsPurged,
          executedAt: referenceDate.toISOString(),
        },
      });
    }

    return {
      businessId,
      skippedByBusinessLegalHold: false,
      customersDeleted,
      auditLogsPurged,
      messageLogsPurged,
    };
  }

  async runCleanupOnce(referenceDate: Date = this.now()): Promise<RetentionRunSummary> {
    if (!this.listBusinessIds) {
      logger.warn('RetentionService.runCleanupOnce invoked without listBusinessIds callback');
    }
    const businessIds = this.listBusinessIds ? await this.listBusinessIds() : [];
    const summary: RetentionRunSummary = {
      executedAt: referenceDate.toISOString(),
      businessesProcessed: 0,
      businessesSkippedByLegalHold: 0,
      totalCustomersDeleted: 0,
      totalAuditLogsPurged: 0,
      totalMessageLogsPurged: 0,
      errors: 0,
    };

    for (const businessId of businessIds) {
      try {
        const result = await this.runCleanupForBusiness(businessId, referenceDate);
        summary.businessesProcessed += 1;
        if (result.skippedByBusinessLegalHold) {
          summary.businessesSkippedByLegalHold += 1;
        }
        summary.totalCustomersDeleted += result.customersDeleted;
        summary.totalAuditLogsPurged += result.auditLogsPurged;
        summary.totalMessageLogsPurged += result.messageLogsPurged;
      } catch (err) {
        summary.errors += 1;
        logger.error({ err, businessId }, 'Retention cleanup failed for business');
      }
    }

    return summary;
  }
}

export const retentionService = new RetentionService();
