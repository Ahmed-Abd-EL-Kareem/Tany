import { generateUuid } from '@/platform/ids.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { cardsRepository, type CardsRepository } from './repository.js';
import { generateCardPublicId, generateCardToken, hashCardToken } from './tokens.js';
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
}

export const cardsService = new CardsService();
