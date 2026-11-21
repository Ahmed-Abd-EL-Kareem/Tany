import { AdminRepository, adminRepository } from './repository.js';
import { NotFoundError } from '@/platform/errors.js';
import { buildPaginationMeta, type PaginationMeta } from '@/platform/pagination.js';
import type {
  AdminBusinessSummaryDto,
  AdminBusinessDetailsDto,
  ListAdminBusinessesFilter,
  ListAdminAuditLogsFilter,
  PlatformStatsOverviewDto,
} from './types.js';
import type { AuditLog } from '@/db/schema/audit.js';

export interface AdminServiceDependencies {
  repository?: AdminRepository;
}

export class AdminService {
  private repository: AdminRepository;

  constructor(deps: AdminServiceDependencies = {}) {
    this.repository = deps.repository ?? adminRepository;
  }

  async listBusinesses(filter: ListAdminBusinessesFilter): Promise<{
    data: AdminBusinessSummaryDto[];
    meta: PaginationMeta;
  }> {
    const { items, total } = await this.repository.listBusinesses(filter);
    return {
      data: items,
      meta: buildPaginationMeta(total, filter),
    };
  }

  async getBusinessDetails(businessId: string): Promise<{ data: AdminBusinessDetailsDto }> {
    const details = await this.repository.getBusinessDetails(businessId);
    if (!details) {
      throw new NotFoundError(`Business not found: ${businessId}`);
    }
    return { data: details };
  }

  async listAuditLogs(filter: ListAdminAuditLogsFilter): Promise<{
    data: AuditLog[];
    meta: PaginationMeta;
  }> {
    const { items, total } = await this.repository.listAuditLogs(filter);
    return {
      data: items,
      meta: buildPaginationMeta(total, filter),
    };
  }

  async getPlatformOverviewStats(): Promise<{ data: PlatformStatsOverviewDto }> {
    const stats = await this.repository.getPlatformOverviewStats();
    return { data: stats };
  }
}

export const adminService = new AdminService();
