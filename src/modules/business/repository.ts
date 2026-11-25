import { eq, inArray } from 'drizzle-orm';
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

  async updateStatus(
    businessId: string,
    status: 'active' | 'suspended',
  ): Promise<Business | null> {
    const [updated] = await this.db
      .update(schema.businesses)
      .set({
        status,
        updatedAt: new Date(),
      })
      .where(eq(schema.businesses.id, businessId))
      .returning();

    return updated ?? null;
  }

  async revokeBusinessSessions(businessId: string): Promise<number> {
    const members = await this.db
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(eq(schema.member.organizationId, businessId));

    const staff = await this.db
      .select({ userId: schema.staffProfiles.userId })
      .from(schema.staffProfiles)
      .where(eq(schema.staffProfiles.businessId, businessId));

    const userIds = Array.from(
      new Set([...members.map((m) => m.userId), ...staff.map((s) => s.userId)]),
    );

    if (userIds.length === 0) {
      return 0;
    }

    const deleted = await this.db
      .delete(schema.session)
      .where(inArray(schema.session.userId, userIds))
      .returning({ id: schema.session.id });

    return deleted.length;
  }

  async listAllIds(): Promise<string[]> {
    const rows = await this.db
      .select({ id: schema.businesses.id })
      .from(schema.businesses);
    return rows.map((r) => r.id);
  }
}

export const businessRepository = new BusinessRepository();
