import { NotFoundError } from '@/platform/errors.js';
import { generateUuid } from '@/platform/ids.js';
import { logger } from '@/config/logger.js';
import {
  programsService as defaultProgramsService,
  programsRepository as defaultProgramsRepository,
} from '@/modules/programs/index.js';
import { brandService as defaultBrandService } from '@/modules/brand/index.js';
import { cardsService as defaultCardsService } from '@/modules/cards/index.js';
import { customersService as defaultCustomersService } from '@/modules/customers/index.js';
import { config as globalConfig } from '@/config/env.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { Card } from '@/db/schema/cards.js';
import type { Customer } from '@/db/schema/customers.js';
import type { WalletClass, WalletObject } from '@/db/schema/wallet.js';
import { WalletRepository, walletRepository as defaultRepository } from './repository.js';
import { getWalletClient } from './client.js';
import { isWalletConfigured, parseWalletConfig } from './config.js';
import { mapProgramAndBrandToWalletClass, mapCardToWalletObject } from './mapper.js';
import type { WalletClient, WalletObjectPayload } from './types.js';
import type { GoogleCallbackBody } from './callback.js';

export interface WalletServiceDependencies {
  repository?: WalletRepository;
  client?: WalletClient;
  programsService?: {
    getProgramById(businessId: string, id: string): Promise<Program | null>;
  };
  programsRepository?: {
    list(
      businessId: string,
      filters: { page: number; limit: number },
    ): Promise<{ items: Program[] }>;
  };
  brandService?: {
    getBrand(explicitBusinessId?: string): Promise<BusinessBrand>;
  };
  cardsService?: {
    getCardByPublicId(publicId: string): Promise<Card | null>;
    getCardById(cardId: string): Promise<Card | null>;
    getCardsByCustomer?: (businessId: string, customerId: string) => Promise<Card[]>;
  };
  customersService?: {
    getCustomerById(businessId: string, id: string): Promise<Customer | null>;
  };
  idGenerator?: () => string;
  issuerId?: string;
  classPrefix?: string;
}

export class WalletService {
  private repository: WalletRepository;
  private client: WalletClient | null;
  private programsService: {
    getProgramById(businessId: string, id: string): Promise<Program | null>;
  };
  private programsRepository: {
    list(
      businessId: string,
      filters: { page: number; limit: number },
    ): Promise<{ items: Program[] }>;
  };
  private brandService: {
    getBrand(explicitBusinessId?: string): Promise<BusinessBrand>;
  };
  private cardsService: {
    getCardByPublicId(publicId: string): Promise<Card | null>;
    getCardById(cardId: string): Promise<Card | null>;
    getCardsByCustomer?: (businessId: string, customerId: string) => Promise<Card[]>;
  };
  private customersService: {
    getCustomerById(businessId: string, id: string): Promise<Customer | null>;
  };
  private idGenerator: () => string;
  private explicitIssuerId?: string;
  private explicitClassPrefix?: string;

  constructor(deps: WalletServiceDependencies = {}) {
    this.repository = deps.repository ?? defaultRepository;
    this.client = deps.client ?? null;
    this.programsService = deps.programsService ?? defaultProgramsService;
    this.programsRepository = deps.programsRepository ?? defaultProgramsRepository;
    this.brandService = deps.brandService ?? defaultBrandService;
    this.cardsService = deps.cardsService ?? defaultCardsService;
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.explicitIssuerId = deps.issuerId;
    this.explicitClassPrefix = deps.classPrefix;
  }

  private getClient(): WalletClient {
    if (this.client) return this.client;
    return getWalletClient();
  }

  private getIssuerAndPrefix(): { issuerId: string; classPrefix: string } {
    if (this.explicitIssuerId) {
      return {
        issuerId: this.explicitIssuerId,
        classPrefix: this.explicitClassPrefix || 'tany',
      };
    }

    if (isWalletConfigured(globalConfig)) {
      try {
        const walletConfig = parseWalletConfig(globalConfig);
        return {
          issuerId: walletConfig.issuerId,
          classPrefix: walletConfig.classPrefix,
        };
      } catch {
        // Fall back below
      }
    }

    return {
      issuerId: globalConfig.GOOGLE_WALLET_ISSUER_ID || '3388000000023247971',
      classPrefix: globalConfig.GOOGLE_WALLET_CLASS_PREFIX || 'tany_dev',
    };
  }

  async syncProgramClass(businessId: string, programId: string): Promise<WalletClass> {
    const program = await this.programsService.getProgramById(businessId, programId);
    if (!program) {
      throw new NotFoundError(
        `Program with id '${programId}' not found for business '${businessId}'`,
      );
    }

    let brand: BusinessBrand | null = null;
    try {
      brand = await this.brandService.getBrand(businessId);
    } catch {
      brand = null;
    }

    const { issuerId, classPrefix } = this.getIssuerAndPrefix();
    const classPayload = mapProgramAndBrandToWalletClass({
      program,
      brand,
      issuerId,
      classPrefix,
    });

    const client = this.getClient();
    await client.createOrUpdateClass(classPayload);

    return this.repository.upsert({
      id: this.idGenerator(),
      businessId,
      programId,
      classId: classPayload.id,
    });
  }

  async getClassByProgram(businessId: string, programId: string): Promise<WalletClass | null> {
    return this.repository.findByProgramId(businessId, programId);
  }

  async getOrCreateCardSaveLink(publicId: string): Promise<{ saveUrl: string }> {
    const card = await this.cardsService.getCardByPublicId(publicId);
    if (!card) {
      throw new NotFoundError(`Card with public ID '${publicId}' not found`);
    }

    let walletClass = await this.repository.findByProgramId(card.businessId, card.programId);
    if (!walletClass) {
      walletClass = await this.syncProgramClass(card.businessId, card.programId);
    }

    let customer: Customer | null = null;
    try {
      customer = await this.customersService.getCustomerById(card.businessId, card.customerId);
    } catch {
      customer = null;
    }

    if (customer && customer.deletedAt) {
      throw new NotFoundError(`Card with public ID '${publicId}' not found`);
    }

    const { issuerId, classPrefix } = this.getIssuerAndPrefix();
    const objectPayload = mapCardToWalletObject({
      card,
      customer,
      classId: walletClass.classId,
      issuerId,
      classPrefix,
    });

    const program = await this.programsService.getProgramById(card.businessId, card.programId);
    let brand: BusinessBrand | null = null;
    try {
      brand = await this.brandService.getBrand(card.businessId);
    } catch {
      brand = null;
    }

    const classPayload = program
      ? mapProgramAndBrandToWalletClass({
          program,
          brand,
          issuerId,
          classPrefix,
        })
      : undefined;

    const client = this.getClient();
    const saveUrl = await client.generateSaveLink({
      loyaltyClasses: classPayload ? [classPayload] : undefined,
      loyaltyObjects: [objectPayload],
    });

    await this.repository.upsertObject({
      id: this.idGenerator(),
      businessId: card.businessId,
      cardId: card.id,
      classId: walletClass.classId,
      objectId: objectPayload.id,
      googleSaveUrl: saveUrl,
      state: 'ACTIVE',
    });

    return { saveUrl };
  }

  async patchCardWalletObject(businessId: string, cardId: string): Promise<void> {
    const walletObject = await this.repository.findObjectByCardId(businessId, cardId);
    if (!walletObject || walletObject.state === 'INACTIVE') {
      // Pass was never saved to Google Wallet or has been deactivated; skip network patch
      return;
    }

    const card = await this.cardsService.getCardById(cardId);
    if (!card || card.businessId !== businessId) {
      return;
    }

    const patch: Partial<WalletObjectPayload> = {
      loyaltyPoints: {
        balance: card.stamps,
        label: 'Stamps',
      },
      secondaryLoyaltyPoints: {
        balance: card.rewardsAvailable,
        label: 'Rewards',
      },
    };

    const client = this.getClient();
    await client.patchObject(walletObject.objectId, patch);

    await this.repository.upsertObject({
      ...walletObject,
      lastSyncedAt: new Date(),
    });
  }

  async syncBusinessClasses(businessId: string): Promise<void> {
    const result = await this.programsRepository.list(businessId, { page: 1, limit: 100 });
    for (const program of result.items) {
      const existingClass = await this.repository.findByProgramId(businessId, program.id);
      if (existingClass) {
        await this.syncProgramClass(businessId, program.id);
      }
    }
  }

  async handleWalletCallback(
    body: GoogleCallbackBody,
  ): Promise<{ received: boolean; eventType: string; objectId: string }> {
    const isInactive = body.eventType === 'del' || body.eventType === 'delete';
    const newState = isInactive ? 'INACTIVE' : 'ACTIVE';

    const updated = await this.repository.updateObjectState(body.objectId, newState);
    if (!updated) {
      logger.warn(
        { objectId: body.objectId, eventType: body.eventType },
        'Received wallet callback for unknown object ID',
      );
    }

    return {
      received: true,
      eventType: body.eventType,
      objectId: body.objectId,
    };
  }

  async getObjectByCardId(businessId: string, cardId: string): Promise<WalletObject | null> {
    return this.repository.findObjectByCardId(businessId, cardId);
  }

  async pushMessageToCustomer(input: {
    businessId: string;
    customerId: string;
    header: string;
    body: string;
    messageId?: string;
    messageType?: 'TEXT' | 'TEXT_AND_NOTIFY';
    signal?: AbortSignal;
  }): Promise<{ pushed: boolean; skippedReason?: string; objectIds: string[] }> {
    const cards = this.cardsService.getCardsByCustomer
      ? await this.cardsService.getCardsByCustomer(input.businessId, input.customerId)
      : [];
    if (cards.length === 0) {
      return {
        pushed: false,
        skippedReason: 'NO_SAVED_WALLET_PASS',
        objectIds: [],
      };
    }

    const activeObjects = await this.repository.findActiveObjectsByCardIds(
      input.businessId,
      cards.map((c) => c.id),
    );

    if (activeObjects.length === 0) {
      return {
        pushed: false,
        skippedReason: 'NO_SAVED_WALLET_PASS',
        objectIds: [],
      };
    }

    const client = this.getClient();
    const pushedObjectIds: string[] = [];

    for (const obj of activeObjects) {
      if (input.signal?.aborted) {
        throw input.signal.reason instanceof Error
          ? input.signal.reason
          : new Error('Wallet message dispatch aborted');
      }

      await client.addMessage(
        obj.objectId,
        {
          id: input.messageId,
          header: input.header,
          body: input.body,
          messageType: input.messageType ?? 'TEXT_AND_NOTIFY',
        },
        { signal: input.signal },
      );
      pushedObjectIds.push(obj.objectId);
    }

    return {
      pushed: true,
      objectIds: pushedObjectIds,
    };
  }

  async deactivateCustomerWalletObjects(
    businessId: string,
    customerId: string,
    cardIds?: string[],
  ): Promise<number> {
    let targetCardIds = cardIds && cardIds.length > 0 ? cardIds : [];
    if (targetCardIds.length === 0 && this.cardsService.getCardsByCustomer) {
      const cards = await this.cardsService.getCardsByCustomer(businessId, customerId);
      targetCardIds = cards.map((c) => c.id);
    }

    if (targetCardIds.length === 0) {
      return 0;
    }

    const deactivated = await this.repository.deactivateObjectsByCardIds(businessId, targetCardIds);
    if (deactivated.length === 0) {
      return 0;
    }

    const client = this.getClient();
    const patchErrors: Error[] = [];

    for (const obj of deactivated) {
      try {
        await client.patchObject(obj.objectId, { state: 'INACTIVE' });
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        patchErrors.push(error);
        logger.warn(
          { err: error, objectId: obj.objectId, businessId, customerId },
          'Failed to patch remote Google Wallet object to INACTIVE during customer deletion',
        );
      }
    }

    if (patchErrors.length > 0) {
      throw new AggregateError(
        patchErrors,
        `Failed to deactivate ${patchErrors.length} remote Google Wallet object(s) for customer '${customerId}'`,
      );
    }

    return deactivated.length;
  }
}

export const walletService = new WalletService();
