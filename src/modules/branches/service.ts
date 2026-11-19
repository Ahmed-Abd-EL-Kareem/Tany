import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  BadRequestError,
} from '@/platform/errors.js';
import { generateUuid } from '@/platform/ids.js';
import { normalizeSlug, generateSlug } from '@/platform/slug.js';
import { buildPaginationMeta, type PaginationMeta } from '@/platform/pagination.js';
import { branchesRepository, type BranchesRepository } from './repository.js';
import { branchPlanLimitChecker, type BranchPlanLimitChecker } from './limits.js';
import type { Branch } from '@/db/schema/branches.js';
import type { CreateBranchInput, UpdateBranchInput, ListBranchesQuery } from './schemas.js';

export interface BranchesServiceDependencies {
  repository?: BranchesRepository;
  limitChecker?: BranchPlanLimitChecker;
  getTenantContext?: () => TenantContext;
  idGenerator?: () => string;
}

export class BranchesService {
  private repository: BranchesRepository;
  private limitChecker: BranchPlanLimitChecker;
  private getTenantContext: () => TenantContext;
  private idGenerator: () => string;

  constructor(deps: BranchesServiceDependencies = {}) {
    this.repository = deps.repository ?? branchesRepository;
    this.limitChecker = deps.limitChecker ?? branchPlanLimitChecker;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
    this.idGenerator = deps.idGenerator ?? generateUuid;
  }

  private assertManagerBranchScope(context: TenantContext, branchId: string): void {
    if (context.role === 'manager' && !context.branchIds.includes(branchId)) {
      throw new ForbiddenError('Access denied: branch is outside your assigned scope');
    }
  }

  async listBranches(query: ListBranchesQuery): Promise<{ data: Branch[]; meta: PaginationMeta }> {
    const context = this.getTenantContext();

    let branchIds: string[] | undefined;
    if (context.role === 'manager') {
      branchIds = context.branchIds;
      if (branchIds.length === 0) {
        return {
          data: [],
          meta: buildPaginationMeta(0, { page: query.page, limit: query.limit }),
        };
      }
    }

    const { items, total } = await this.repository.list(context.businessId, {
      branchIds,
      isActive: query.isActive,
      page: query.page,
      limit: query.limit,
    });

    const meta = buildPaginationMeta(total, {
      page: query.page,
      limit: query.limit,
    });

    return { data: items, meta };
  }

  async getBranch(branchId: string): Promise<Branch> {
    const context = this.getTenantContext();
    this.assertManagerBranchScope(context, branchId);

    const branch = await this.repository.findById(context.businessId, branchId);
    if (!branch) {
      throw new NotFoundError('Branch not found');
    }

    return branch;
  }

  async findBranchById(businessId: string, branchId: string): Promise<Branch | null> {
    return this.repository.findById(businessId, branchId);
  }

  async createBranch(input: CreateBranchInput): Promise<Branch> {
    const context = this.getTenantContext();

    // 1. Plan limits verification
    await this.limitChecker.checkBranchLimit(context.businessId);

    // 2. Resolve slug
    let finalSlug: string;
    if (input.slug) {
      const normalizedSlug = normalizeSlug(input.slug);
      const existing = await this.repository.findBySlug(context.businessId, normalizedSlug);
      if (existing) {
        throw new ConflictError('A branch with this slug already exists in this business');
      }
      finalSlug = normalizedSlug;
    } else {
      finalSlug = await generateSlug(
        input.name,
        async (candidate) => {
          const found = await this.repository.findBySlug(context.businessId, candidate);
          return Boolean(found);
        },
        'branch',
      );
    }

    // 3. Create branch record
    const created = await this.repository.create({
      id: this.idGenerator(),
      businessId: context.businessId,
      name: input.name,
      slug: finalSlug,
      address: input.address ?? null,
      phone: input.phone ?? null,
      isActive: true,
    });

    return created;
  }

  async updateBranch(branchId: string, input: UpdateBranchInput): Promise<Branch> {
    const context = this.getTenantContext();
    this.assertManagerBranchScope(context, branchId);

    const currentBranch = await this.repository.findById(context.businessId, branchId);
    if (!currentBranch) {
      throw new NotFoundError('Branch not found');
    }

    // Check slug collision if updating slug
    let newSlug: string | undefined;
    if (input.slug) {
      newSlug = normalizeSlug(input.slug);
      if (newSlug !== currentBranch.slug) {
        const conflict = await this.repository.findBySlug(context.businessId, newSlug);
        if (conflict && conflict.id !== branchId) {
          throw new ConflictError('A branch with this slug already exists in this business');
        }
      }
    }

    // Prevent deactivating the only active branch of the business
    if (input.isActive === false && currentBranch.isActive === true) {
      const activeCount = await this.repository.countActive(context.businessId);
      if (activeCount <= 1) {
        throw new BadRequestError('Cannot deactivate the only active branch of the business');
      }
    }

    const updated = await this.repository.update(context.businessId, branchId, {
      name: input.name,
      slug: newSlug,
      address: input.address,
      phone: input.phone,
      isActive: input.isActive,
    });

    if (!updated) {
      throw new NotFoundError('Branch not found');
    }

    return updated;
  }

  async deactivateBranch(branchId: string): Promise<Branch> {
    return this.updateBranch(branchId, { isActive: false });
  }
}

export const branchesService = new BranchesService();
