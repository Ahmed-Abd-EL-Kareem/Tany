import { eq, and, inArray, count, desc } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { Branch, NewBranch } from '@/db/schema/branches.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface ListBranchesFilter {
  branchIds?: string[];
  isActive?: boolean;
  page: number;
  limit: number;
}

export interface BranchesRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class BranchesRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: BranchesRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findById(businessId: string, branchId: string): Promise<Branch | null> {
    const [branch] = await this.db
      .select()
      .from(schema.branches)
      .where(and(eq(schema.branches.id, branchId), eq(schema.branches.businessId, businessId)))
      .limit(1);

    return branch ?? null;
  }

  async findBySlug(businessId: string, slug: string): Promise<Branch | null> {
    const [branch] = await this.db
      .select()
      .from(schema.branches)
      .where(and(eq(schema.branches.slug, slug), eq(schema.branches.businessId, businessId)))
      .limit(1);

    return branch ?? null;
  }

  async create(data: NewBranch): Promise<Branch> {
    const [created] = await this.db.insert(schema.branches).values(data).returning();

    return created;
  }

  async update(
    businessId: string,
    branchId: string,
    data: Partial<Pick<Branch, 'name' | 'slug' | 'address' | 'phone' | 'isActive'>>,
  ): Promise<Branch | null> {
    const [updated] = await this.db
      .update(schema.branches)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.branches.id, branchId), eq(schema.branches.businessId, businessId)))
      .returning();

    return updated ?? null;
  }

  async countActive(businessId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(schema.branches)
      .where(and(eq(schema.branches.businessId, businessId), eq(schema.branches.isActive, true)));

    return res ? Number(res.total) : 0;
  }

  async list(
    businessId: string,
    filters: ListBranchesFilter,
  ): Promise<{ items: Branch[]; total: number }> {
    const conditions = [eq(schema.branches.businessId, businessId)];

    if (filters.isActive !== undefined) {
      conditions.push(eq(schema.branches.isActive, filters.isActive));
    }

    if (filters.branchIds && filters.branchIds.length > 0) {
      conditions.push(inArray(schema.branches.id, filters.branchIds));
    }

    const whereClause = and(...conditions);
    const offset = (Math.max(1, filters.page) - 1) * filters.limit;

    const [countResult] = await this.db
      .select({ total: count() })
      .from(schema.branches)
      .where(whereClause);

    const total = countResult ? Number(countResult.total) : 0;

    const items = await this.db
      .select()
      .from(schema.branches)
      .where(whereClause)
      .orderBy(desc(schema.branches.createdAt))
      .limit(filters.limit)
      .offset(offset);

    return { items, total };
  }
}

export const branchesRepository = new BranchesRepository();
