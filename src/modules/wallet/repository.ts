import { eq, and } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { WalletClass, NewWalletClass } from '@/db/schema/wallet.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface WalletRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class WalletRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: WalletRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findByProgramId(businessId: string, programId: string): Promise<WalletClass | null> {
    const [record] = await this.db
      .select()
      .from(schema.walletClasses)
      .where(
        and(
          eq(schema.walletClasses.programId, programId),
          eq(schema.walletClasses.businessId, businessId)
        )
      )
      .limit(1);

    return record ?? null;
  }

  async findByClassId(classId: string): Promise<WalletClass | null> {
    const [record] = await this.db
      .select()
      .from(schema.walletClasses)
      .where(eq(schema.walletClasses.classId, classId))
      .limit(1);

    return record ?? null;
  }

  async create(data: NewWalletClass): Promise<WalletClass> {
    const [created] = await this.db
      .insert(schema.walletClasses)
      .values(data)
      .returning();

    return created;
  }

  async updateVersion(businessId: string, programId: string): Promise<WalletClass | null> {
    const existing = await this.findByProgramId(businessId, programId);
    if (!existing) return null;

    const [updated] = await this.db
      .update(schema.walletClasses)
      .set({
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.walletClasses.programId, programId),
          eq(schema.walletClasses.businessId, businessId)
        )
      )
      .returning();

    return updated ?? null;
  }

  async upsert(data: NewWalletClass): Promise<WalletClass> {
    const existing = await this.findByProgramId(data.businessId, data.programId);
    if (existing) {
      const [updated] = await this.db
        .update(schema.walletClasses)
        .set({
          classId: data.classId,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.walletClasses.programId, data.programId),
            eq(schema.walletClasses.businessId, data.businessId)
          )
        )
        .returning();
      return updated;
    }

    return this.create(data);
  }
}

export const walletRepository = new WalletRepository();
