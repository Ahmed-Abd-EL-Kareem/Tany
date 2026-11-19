import { eq } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { BusinessBrand, NewBusinessBrand } from '@/db/schema/brand.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface BrandRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class BrandRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: BrandRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findByBusinessId(businessId: string): Promise<BusinessBrand | null> {
    const [brand] = await this.db
      .select()
      .from(schema.businessBrand)
      .where(eq(schema.businessBrand.businessId, businessId))
      .limit(1);

    return brand ?? null;
  }

  async upsert(data: NewBusinessBrand): Promise<BusinessBrand> {
    const [saved] = await this.db
      .insert(schema.businessBrand)
      .values(data)
      .onConflictDoUpdate({
        target: schema.businessBrand.businessId,
        set: {
          primaryColor: data.primaryColor,
          secondaryColor: data.secondaryColor,
          accentColor: data.accentColor,
          backgroundColor: data.backgroundColor,
          textColor: data.textColor,
          radius: data.radius,
          fontKey: data.fontKey,
          updatedAt: new Date(),
        },
      })
      .returning();

    return saved;
  }
}

export const brandRepository = new BrandRepository();
