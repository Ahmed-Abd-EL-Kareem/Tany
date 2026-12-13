import { generateUuid } from '@/platform/ids.js';
import { NotFoundError, ForbiddenError, BadRequestError } from '@/platform/errors.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';
import type { TenantContext } from '@/platform/tenant-context.js';
import { cardsRepository, type CardsRepository } from './repository.js';
import {
  generateCardPublicId,
  generateCardToken,
  hashCardToken,
  verifyCardToken,
} from './tokens.js';
import {
  customersService as defaultCustomersService,
  type CustomersService,
} from '@/modules/customers/index.js';
import {
  programsService as defaultProgramsService,
  type ProgramsService,
} from '@/modules/programs/index.js';
import type { Card } from '@/db/schema/cards.js';
import type { CardLookupPayload } from './schemas.js';

export interface IssueCardInput {
  businessId: string;
  programId: string;
  customerId: string;
}

export interface LookupCardInput {
  token?: string;
  phone?: string;
  programId?: string;
  branchId?: string;
}

export type CardLookupResult = CardLookupPayload;

export interface CardsServiceDependencies {
  repository?: CardsRepository;
  idGenerator?: () => string;
  publicIdGenerator?: () => string;
  tokenGenerator?: () => string;
  eventBus?: TypedEventBus;
  customersService?: CustomersService;
  programsService?: ProgramsService;
}

export class CardsService {
  private repository: CardsRepository;
  private idGenerator: () => string;
  private publicIdGenerator: () => string;
  private tokenGenerator: () => string;
  private eventBus: TypedEventBus;
  private customersService: CustomersService;
  private programsService: ProgramsService;

  constructor(deps: CardsServiceDependencies = {}) {
    this.repository = deps.repository ?? cardsRepository;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.publicIdGenerator = deps.publicIdGenerator ?? generateCardPublicId;
    this.tokenGenerator = deps.tokenGenerator ?? generateCardToken;
    this.eventBus = deps.eventBus ?? defaultEventBus;
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.programsService = deps.programsService ?? defaultProgramsService;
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

    try {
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
    } catch (err: unknown) {
      // Concurrency resilience: if a race condition occurred and another request
      // inserted the card between findByProgramAndCustomer and create, fetch and return it
      const isUniqueViolation =
        (typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code: string }).code === '23505') ||
        (typeof err === 'object' &&
          err !== null &&
          'cause' in err &&
          typeof (err as { cause: unknown }).cause === 'object' &&
          (err as { cause: { code?: string } }).cause?.code === '23505');

      if (isUniqueViolation) {
        const fallback = await this.repository.findByProgramAndCustomer(
          input.programId,
          input.customerId,
        );
        if (fallback) {
          return { card: fallback, isNew: false, plainToken: null };
        }
      }
      throw err;
    }
  }

  async getCardByPublicId(publicId: string): Promise<Card | null> {
    return this.repository.findByPublicId(publicId);
  }

  async getCardById(cardId: string): Promise<Card | null> {
    return this.repository.findById(cardId);
  }

  async getCardsByBusiness(businessId: string): Promise<Card[]> {
    return this.repository.findByBusiness(businessId);
  }

  async getCardsByCustomer(businessId: string, customerId: string): Promise<Card[]> {
    return this.repository.findCardsByCustomer(businessId, customerId);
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

  async revokeCustomerCards(businessId: string, customerId: string): Promise<number> {
    return this.repository.revokeTokensByCustomer(businessId, customerId);
  }

  async getLatestActivityByCustomer(businessId: string): Promise<Map<string, Date>> {
    return this.repository.getLatestActivityByCustomer(businessId);
  }

  async lookupCard(context: TenantContext, input: LookupCardInput): Promise<CardLookupResult> {
    const businessId = context.businessId;

    // 1. Fail-closed branch authorization check for non-owner/non-superadmin staff (SEC-03)
    if (context.role !== 'owner' && context.role !== 'superadmin') {
      if (!context.branchIds || context.branchIds.length === 0) {
        throw new ForbiddenError('No active branch assignments found for your staff profile');
      }
      if (!input.branchId) {
        throw new ForbiddenError('branchId is required for branch-scoped card lookup');
      }
      if (!context.branchIds.includes(input.branchId)) {
        throw new ForbiddenError('You are not authorized to perform operations for this branch');
      }
    }

    let card: Card | null = null;

    // 2. Resolve card via token or phone
    if (input.token) {
      const tokenHash = hashCardToken(input.token);
      const found = await this.repository.findByTokenHash(tokenHash);

      // Enforce strict tenant boundary & existence check
      if (!found || found.businessId !== businessId) {
        throw new NotFoundError('Card not found');
      }

      // Constant-time verification
      if (!verifyCardToken(input.token, found.cardTokenHash)) {
        throw new NotFoundError('Card not found');
      }

      card = found;
    } else if (input.phone) {
      const normalizedPhone = normalizeEgyptianPhone(input.phone);
      const customer = await this.customersService.getCustomerByPhone(businessId, normalizedPhone);

      if (!customer || customer.deletedAt) {
        throw new NotFoundError('Customer not found');
      }

      if (input.programId) {
        const found = await this.repository.findByProgramAndCustomer(input.programId, customer.id);
        if (!found || found.businessId !== businessId) {
          throw new NotFoundError('Card not found for this program');
        }
        card = found;
      } else {
        const customerCards = await this.repository.findCardsByCustomer(businessId, customer.id);
        if (customerCards.length === 0) {
          throw new NotFoundError('Card not found for this customer');
        }

        // Prefer card whose program is currently published
        let activeCard: Card | null = null;
        for (const candidate of customerCards) {
          const prg = await this.programsService.getProgramById(businessId, candidate.programId);
          if (prg && prg.status === 'published') {
            activeCard = candidate;
            break;
          }
        }

        card = activeCard ?? customerCards[0];
      }
    } else {
      throw new BadRequestError('Either token or phone query parameter is required');
    }

    if (!card) {
      throw new NotFoundError('Card not found');
    }

    // 3. Resolve Customer details
    const customer = await this.customersService.getCustomerById(businessId, card.customerId);
    if (!customer || customer.deletedAt) {
      throw new NotFoundError('Customer not found');
    }

    // 4. Resolve Program details
    const program = await this.programsService.getProgramById(businessId, card.programId);
    if (!program) {
      throw new NotFoundError('Program not found');
    }

    // 5. Calculate POS Progress
    const stampsUntilReward = Math.max(0, program.stampsRequired - card.stamps);
    const isRewardAvailable = card.rewardsAvailable > 0;

    return {
      card: {
        id: card.id,
        publicId: card.publicId,
        stamps: card.stamps,
        rewardsAvailable: card.rewardsAvailable,
        lastVisitAt: card.lastVisitAt,
      },
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
      },
      program: {
        id: program.id,
        name: program.name,
        stampsRequired: program.stampsRequired,
        rewardText: program.rewardText,
        status: program.status,
      },
      progress: {
        stampsUntilReward,
        isRewardAvailable,
      },
    };
  }
}

export const cardsService = new CardsService();
