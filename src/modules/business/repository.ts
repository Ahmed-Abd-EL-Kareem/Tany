import { eq } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { Business } from '@/db/schema/business.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface BusinessRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class BusinessRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: BusinessRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findById(businessId: string): Promise<Business | null> {
    const [business] = await this.db
      .select()
      .from(schema.businesses)
      .where(eq(schema.businesses.id, businessId))
      .limit(1);

    return business ?? null;
  }

  async update(
    businessId: string,
    data: Partial<Pick<Business, 'name' | 'contactEmail' | 'contactPhone' | 'locale'>>,
  ): Promise<Business | null> {
    const [updated] = await this.db
      .update(schema.businesses)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(schema.businesses.id, businessId))
      .returning();

    return updated ?? null;
  }
}

export const businessRepository = new BusinessRepository();
