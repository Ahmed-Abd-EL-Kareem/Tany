import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { NotFoundError } from '@/platform/errors.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { businessRepository, type BusinessRepository } from './repository.js';
import type { Business } from '@/db/schema/business.js';
import type { UpdateBusinessInput } from './schemas.js';

export interface BusinessServiceDependencies {
  repository?: BusinessRepository;
  eventBus?: TypedEventBus;
  getTenantContext?: () => TenantContext;
}

export class BusinessService {
  private repository: BusinessRepository;
  private eventBus: TypedEventBus;
  private getTenantContext: () => TenantContext;

  constructor(deps: BusinessServiceDependencies = {}) {
    this.repository = deps.repository ?? businessRepository;
    this.eventBus = deps.eventBus ?? defaultEventBus;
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
}

export const businessService = new BusinessService();
