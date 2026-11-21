import { eq, and, count, desc, ne } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { Program, NewProgram } from '@/db/schema/programs.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface ListProgramsFilter {
  status?: string;
  page: number;
  limit: number;
}

export interface ProgramsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class ProgramsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: ProgramsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findById(businessId: string, programId: string): Promise<Program | null> {
    const [program] = await this.db
      .select()
      .from(schema.programs)
      .where(and(eq(schema.programs.id, programId), eq(schema.programs.businessId, businessId)))
      .limit(1);

    return program ?? null;
  }

  async findBySlug(slug: string): Promise<Program | null> {
    const [program] = await this.db
      .select()
      .from(schema.programs)
      .where(eq(schema.programs.slug, slug))
      .limit(1);

    return program ?? null;
  }

  async slugExists(slug: string, excludeId?: string): Promise<boolean> {
    const conditions = [eq(schema.programs.slug, slug)];
    if (excludeId) {
      conditions.push(ne(schema.programs.id, excludeId));
    }

    const [res] = await this.db
      .select({ count: count() })
      .from(schema.programs)
      .where(and(...conditions))
      .limit(1);

    return res ? Number(res.count) > 0 : false;
  }

  async create(data: NewProgram): Promise<Program> {
    const [created] = await this.db.insert(schema.programs).values(data).returning();
    return created;
  }

  async update(
    businessId: string,
    programId: string,
    data: Partial<
      Pick<
        Program,
        'name' | 'slug' | 'stampsRequired' | 'rewardText' | 'design' | 'status' | 'updatedAt'
      >
    >,
  ): Promise<Program | null> {
    const [updated] = await this.db
      .update(schema.programs)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.programs.id, programId), eq(schema.programs.businessId, businessId)))
      .returning();

    return updated ?? null;
  }

  async countActive(businessId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(schema.programs)
      .where(
        and(eq(schema.programs.businessId, businessId), eq(schema.programs.status, 'published')),
      );

    return res ? Number(res.total) : 0;
  }

  async countNonArchived(businessId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(schema.programs)
      .where(
        and(eq(schema.programs.businessId, businessId), ne(schema.programs.status, 'archived')),
      );

    return res ? Number(res.total) : 0;
  }

  async list(
    businessId: string,
    filters: ListProgramsFilter,
  ): Promise<{ items: Program[]; total: number }> {
    const conditions = [eq(schema.programs.businessId, businessId)];

    if (filters.status) {
      conditions.push(eq(schema.programs.status, filters.status));
    }

    const whereClause = and(...conditions);
    const offset = (Math.max(1, filters.page) - 1) * filters.limit;

    const [countResult] = await this.db
      .select({ total: count() })
      .from(schema.programs)
      .where(whereClause);

    const total = countResult ? Number(countResult.total) : 0;

    const items = await this.db
      .select()
      .from(schema.programs)
      .where(whereClause)
      .orderBy(desc(schema.programs.createdAt))
      .limit(filters.limit)
      .offset(offset);

    return { items, total };
  }
}

export const programsRepository = new ProgramsRepository();
