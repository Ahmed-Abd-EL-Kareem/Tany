import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { NotFoundError, BadRequestError } from '@/platform/errors.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { auditService as defaultAuditService, type AuditService } from '@/modules/audit/index.js';
import { businessRepository, type BusinessRepository } from './repository.js';
import type { Business } from '@/db/schema/business.js';
import type { UpdateBusinessInput } from './schemas.js';

export interface BusinessServiceDependencies {
  repository?: BusinessRepository;
  eventBus?: TypedEventBus;
  auditService?: AuditService;
  getTenantContext?: () => TenantContext;
}

export class BusinessService {
  private repository: BusinessRepository;
  private eventBus: TypedEventBus;
  private auditService: AuditService;
  private getTenantContext: () => TenantContext;

  constructor(deps: BusinessServiceDependencies = {}) {
    this.repository = deps.repository ?? businessRepository;
    this.eventBus = deps.eventBus ?? defaultEventBus;
    this.auditService = deps.auditService ?? defaultAuditService;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
  }

  async getProfile(): Promise<Business> {
    const { businessId } = this.getTenantContext();
    const business = await this.repository.findById(businessId);

    if (!business) {
      throw new NotFoundError('Business not found');
    }

    return business;
  }

  async updateProfile(input: UpdateBusinessInput): Promise<Business> {
    const { businessId } = this.getTenantContext();

    const dataToUpdate: Partial<
      Pick<Business, 'name' | 'contactEmail' | 'contactPhone' | 'locale'>
    > = {};

    if (input.name !== undefined) {
      dataToUpdate.name = input.name;
    }
    if (input.contactEmail !== undefined) {
      dataToUpdate.contactEmail = input.contactEmail;
    }
    if (input.contactPhone !== undefined) {
      dataToUpdate.contactPhone = input.contactPhone;
    }
    if (input.locale !== undefined) {
      dataToUpdate.locale = input.locale;
    }

    const updated = await this.repository.update(businessId, dataToUpdate);

    if (!updated) {
      throw new NotFoundError('Business not found');
    }

    await this.eventBus.emit('business.updated', {
      businessId,
      updatedFields: Object.keys(dataToUpdate),
    });

    return updated;
  }

  async suspendBusiness(
    businessId: string,
    actorId: string,
    reason?: string,
  ): Promise<Business> {
    const business = await this.repository.findById(businessId);
    if (!business) {
      throw new NotFoundError(`Business with ID '${businessId}' was not found`);
    }

    if (business.status === 'suspended') {
      throw new BadRequestError('Business is already suspended');
    }

    const updated = await this.repository.updateStatus(businessId, 'suspended');
    if (!updated) {
      throw new NotFoundError(`Business with ID '${businessId}' was not found`);
    }

    // Revoke all active sessions for members/staff of this business
    await this.repository.revokeBusinessSessions(businessId);

    // Audit log
    await this.auditService.record({
      action: 'business.suspended',
      target: businessId,
      actorId,
      businessId,
      metadata: reason ? { reason } : undefined,
    });

    // Domain event
    await this.eventBus.emit('business.suspended', {
      businessId,
      reason,
      suspendedAt: updated.updatedAt.toISOString(),
    });

    return updated;
  }

  async reactivateBusiness(businessId: string, actorId: string): Promise<Business> {
    const business = await this.repository.findById(businessId);
    if (!business) {
      throw new NotFoundError(`Business with ID '${businessId}' was not found`);
    }

    if (business.status === 'active') {
      throw new BadRequestError('Business is already active');
    }

    const updated = await this.repository.updateStatus(businessId, 'active');
    if (!updated) {
      throw new NotFoundError(`Business with ID '${businessId}' was not found`);
    }

    // Audit log
    await this.auditService.record({
      action: 'business.reactivated',
      target: businessId,
      actorId,
      businessId,
    });

    // Domain event
    await this.eventBus.emit('business.reactivated', {
      businessId,
      reactivatedAt: updated.updatedAt.toISOString(),
    });

    return updated;
  }
}

export const businessService = new BusinessService();
