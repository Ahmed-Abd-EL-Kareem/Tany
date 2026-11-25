import { eq, and, inArray } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { WalletClass, NewWalletClass, WalletObject, NewWalletObject } from '@/db/schema/wallet.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface WalletRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class WalletRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: WalletRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  // --- Classes ---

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

  // --- Objects ---

  async findObjectByCardId(businessId: string, cardId: string): Promise<WalletObject | null> {
    const [record] = await this.db
      .select()
      .from(schema.walletObjects)
      .where(
        and(
          eq(schema.walletObjects.cardId, cardId),
          eq(schema.walletObjects.businessId, businessId)
        )
      )
      .limit(1);

    return record ?? null;
  }

  async findObjectByObjectId(objectId: string): Promise<WalletObject | null> {
    const [record] = await this.db
      .select()
      .from(schema.walletObjects)
      .where(eq(schema.walletObjects.objectId, objectId))
      .limit(1);

    return record ?? null;
  }

  async createObject(data: NewWalletObject): Promise<WalletObject> {
    const [created] = await this.db
      .insert(schema.walletObjects)
      .values(data)
      .returning();

    return created;
  }

  async upsertObject(data: NewWalletObject): Promise<WalletObject> {
    const existing = await this.findObjectByCardId(data.businessId, data.cardId);
    if (existing) {
      const [updated] = await this.db
        .update(schema.walletObjects)
        .set({
          classId: data.classId,
          objectId: data.objectId,
          googleSaveUrl: data.googleSaveUrl ?? existing.googleSaveUrl,
          state: data.state ?? existing.state,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.walletObjects.cardId, data.cardId),
            eq(schema.walletObjects.businessId, data.businessId)
          )
        )
        .returning();
      return updated;
    }

    return this.createObject(data);
  }

  async updateObjectState(objectId: string, state: string): Promise<WalletObject | null> {
    const [updated] = await this.db
      .update(schema.walletObjects)
      .set({
        state,
        updatedAt: new Date(),
      })
      .where(eq(schema.walletObjects.objectId, objectId))
      .returning();

    return updated ?? null;
  }

  async findActiveObjectsByCardIds(
    businessId: string,
    cardIds: string[],
  ): Promise<WalletObject[]> {
    if (cardIds.length === 0) {
      return [];
    }

    return this.db
      .select()
      .from(schema.walletObjects)
      .where(
        and(
          eq(schema.walletObjects.businessId, businessId),
          inArray(schema.walletObjects.cardId, cardIds),
          eq(schema.walletObjects.state, 'ACTIVE'),
        ),
      );
  }

  async deactivateObjectsByCardIds(
    businessId: string,
    cardIds: string[],
  ): Promise<WalletObject[]> {
    if (cardIds.length === 0) {
      return [];
    }

    return this.db
      .update(schema.walletObjects)
      .set({
        state: 'INACTIVE',
        googleSaveUrl: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.walletObjects.businessId, businessId),
          inArray(schema.walletObjects.cardId, cardIds),
        ),
      )
      .returning();
  }
}

export const walletRepository = new WalletRepository();
