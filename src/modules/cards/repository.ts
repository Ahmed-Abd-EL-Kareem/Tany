import { eq, and, desc, sql } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { generateUuid } from '@/platform/ids.js';
import type { Card, NewCard } from '@/db/schema/cards.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface CardsRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class CardsRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: CardsRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findByProgramAndCustomer(programId: string, customerId: string): Promise<Card | null> {
    const [card] = await this.db
      .select()
      .from(schema.cards)
      .where(and(eq(schema.cards.programId, programId), eq(schema.cards.customerId, customerId)))
      .limit(1);

    return card ?? null;
  }

  async findById(id: string): Promise<Card | null> {
    const [card] = await this.db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.id, id))
      .limit(1);

    return card ?? null;
  }

  async findByPublicId(publicId: string): Promise<Card | null> {
    const [card] = await this.db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.publicId, publicId))
      .limit(1);

    return card ?? null;
  }

  async findByTokenHash(tokenHash: string): Promise<Card | null> {
    const [card] = await this.db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.cardTokenHash, tokenHash))
      .limit(1);

    return card ?? null;
  }

  async findCardsByCustomer(
    businessId: string,
    customerId: string,
    programId?: string,
  ): Promise<Card[]> {
    const conditions = [
      eq(schema.cards.businessId, businessId),
      eq(schema.cards.customerId, customerId),
    ];
    if (programId) {
      conditions.push(eq(schema.cards.programId, programId));
    }

    return this.db
      .select()
      .from(schema.cards)
      .where(and(...conditions))
      .orderBy(desc(schema.cards.lastVisitAt), desc(schema.cards.updatedAt));
  }

  async findByBusiness(businessId: string): Promise<Card[]> {
    return this.db
      .select()
      .from(schema.cards)
      .where(eq(schema.cards.businessId, businessId))
      .orderBy(desc(schema.cards.lastVisitAt), desc(schema.cards.updatedAt));
  }

  async updateTokenHash(id: string, cardTokenHash: string): Promise<Card | null> {
    const [updated] = await this.db
      .update(schema.cards)
      .set({
        cardTokenHash,
        updatedAt: new Date(),
      })
      .where(eq(schema.cards.id, id))
      .returning();

    return updated ?? null;
  }

  async create(data: NewCard): Promise<Card> {
    const [created] = await this.db.insert(schema.cards).values(data).returning();
    return created;
  }

  async update(id: string, data: Partial<NewCard>): Promise<Card | null> {
    const [updated] = await this.db
      .update(schema.cards)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(schema.cards.id, id))
      .returning();

    return updated ?? null;
  }

  async revokeTokensByCustomer(businessId: string, customerId: string): Promise<number> {
    const now = new Date();
    return this.db.transaction(async (tx) => {
      const customerCards = await tx
        .select({ id: schema.cards.id })
        .from(schema.cards)
        .where(
          and(eq(schema.cards.businessId, businessId), eq(schema.cards.customerId, customerId)),
        );

      for (const card of customerCards) {
        await tx
          .update(schema.cards)
          .set({
            cardTokenHash: `revoked_${generateUuid()}`,
            updatedAt: now,
          })
          .where(and(eq(schema.cards.id, card.id), eq(schema.cards.businessId, businessId)));
      }

      return customerCards.length;
    });
  }

  async getLatestActivityByCustomer(businessId: string): Promise<Map<string, Date>> {
    const rows = await this.db
      .select({
        customerId: schema.cards.customerId,
        lastActivity: sql<
          Date | string
        >`MAX(COALESCE(${schema.cards.lastVisitAt}, ${schema.cards.createdAt}))`,
      })
      .from(schema.cards)
      .where(eq(schema.cards.businessId, businessId))
      .groupBy(schema.cards.customerId);

    const result = new Map<string, Date>();
    for (const row of rows) {
      if (row.lastActivity) {
        result.set(row.customerId, new Date(row.lastActivity));
      }
    }
    return result;
  }
}

export const cardsRepository = new CardsRepository();
