import { generateUuid } from '@/platform/ids.js';
import { NotFoundError } from '@/platform/errors.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { cardsRepository, type CardsRepository } from './repository.js';
import {
  generateCardPublicId,
  generateCardToken,
  hashCardToken,
  verifyCardToken,
} from './tokens.js';
import type { Card } from '@/db/schema/cards.js';

export interface IssueCardInput {
  businessId: string;
  programId: string;
  customerId: string;
}

export interface CardsServiceDependencies {
  repository?: CardsRepository;
  idGenerator?: () => string;
  publicIdGenerator?: () => string;
  tokenGenerator?: () => string;
  eventBus?: TypedEventBus;
}

export class CardsService {
  private repository: CardsRepository;
  private idGenerator: () => string;
  private publicIdGenerator: () => string;
  private tokenGenerator: () => string;
  private eventBus: TypedEventBus;

  constructor(deps: CardsServiceDependencies = {}) {
    this.repository = deps.repository ?? cardsRepository;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.publicIdGenerator = deps.publicIdGenerator ?? generateCardPublicId;
    this.tokenGenerator = deps.tokenGenerator ?? generateCardToken;
    this.eventBus = deps.eventBus ?? defaultEventBus;
  }

  async issueOrGetCard(input: IssueCardInput): Promise<{
    card: Card;
    isNew: boolean;
    plainToken: string | null;
  }> {
    const existing = await this.repository.findByProgramAndCustomer(
      input.programId,
      input.customerId,
    );

    if (existing) {
      return { card: existing, isNew: false, plainToken: null };
    }

    const cardId = this.idGenerator();
    const publicId = this.publicIdGenerator();
    const plainToken = this.tokenGenerator();
    const cardTokenHash = hashCardToken(plainToken);

    const created = await this.repository.create({
      id: cardId,
      businessId: input.businessId,
      programId: input.programId,
      customerId: input.customerId,
      publicId,
      cardTokenHash,
      stamps: 0,
      rewardsAvailable: 0,
    });

    await this.eventBus.emit('card.created', {
      businessId: input.businessId,
      programId: input.programId,
      customerId: input.customerId,
      cardId: created.id,
      publicId: created.publicId,
    });

    return { card: created, isNew: true, plainToken };
  }

  async getCardByPublicId(publicId: string): Promise<Card | null> {
    return this.repository.findByPublicId(publicId);
  }

  async getCardByToken(businessId: string, plainToken: string): Promise<Card | null> {
    if (!plainToken || typeof plainToken !== 'string') {
      return null;
    }

    const tokenHash = hashCardToken(plainToken);
    const card = await this.repository.findByTokenHash(tokenHash);

    if (!card) {
      return null;
    }

    // Enforce tenant boundary: card must belong to the active business
    if (card.businessId !== businessId) {
      return null;
    }

    // Constant-time hash verification
    if (!verifyCardToken(plainToken, card.cardTokenHash)) {
      return null;
    }

    return card;
  }

  async rotateCardToken(
    businessId: string,
    cardId: string,
  ): Promise<{ card: Card; newPlainToken: string }> {
    const existing = await this.repository.findById(cardId);

    if (!existing || existing.businessId !== businessId) {
      throw new NotFoundError('Card not found');
    }

    const newPlainToken = this.tokenGenerator();
    const newHash = hashCardToken(newPlainToken);
    const updated = await this.repository.updateTokenHash(existing.id, newHash);

    if (!updated) {
      throw new NotFoundError('Card not found');
    }

    return { card: updated, newPlainToken };
  }
}

export const cardsService = new CardsService();
