import {
  customersService as defaultCustomersService,
  isCustomerEligibleForMarketing,
  type CustomersService,
} from '@/modules/customers/index.js';
import { cardsService as defaultCardsService, type CardsService } from '@/modules/cards/index.js';
import {
  programsService as defaultProgramsService,
  type ProgramsService,
} from '@/modules/programs/index.js';
import { BadRequestError } from '@/platform/errors.js';
import type { CampaignSegmentConfig, CampaignSegmentType } from '@/db/schema/campaigns.js';
import type { Customer } from '@/db/schema/customers.js';
import type { SegmentRecipient } from './types.js';

export interface SegmentResolverDependencies {
  customersService?: CustomersService;
  cardsService?: CardsService;
  programsService?: ProgramsService;
  now?: () => Date;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export class SegmentResolver {
  private customersService: CustomersService;
  private cardsService: CardsService;
  private programsService: ProgramsService;
  private now: () => Date;

  constructor(deps: SegmentResolverDependencies = {}) {
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.cardsService = deps.cardsService ?? defaultCardsService;
    this.programsService = deps.programsService ?? defaultProgramsService;
    this.now = deps.now ?? (() => new Date());
  }

  async resolveAudience(
    businessId: string,
    segmentType: CampaignSegmentType,
    config: CampaignSegmentConfig = {},
  ): Promise<SegmentRecipient[]> {
    const consentingCustomers = await this.customersService.getConsentingCustomers(businessId);
    const eligibleCustomers = consentingCustomers.filter((customer) =>
      isCustomerEligibleForMarketing(customer),
    );

    if (eligibleCustomers.length === 0) {
      return [];
    }

    if (segmentType === 'all') {
      return this.resolveAll(businessId, eligibleCustomers, config);
    }

    if (segmentType === 'inactive_days') {
      return this.resolveInactiveDays(businessId, eligibleCustomers, config);
    }

    if (segmentType === 'near_reward') {
      return this.resolveNearReward(businessId, eligibleCustomers, config);
    }

    throw new BadRequestError(`Unsupported segment type: ${String(segmentType)}`);
  }

  private async resolveAll(
    businessId: string,
    eligibleCustomers: Customer[],
    config: CampaignSegmentConfig,
  ): Promise<SegmentRecipient[]> {
    if (!config.programId) {
      return eligibleCustomers.map((customer) => ({
        customerId: customer.id,
        name: customer.name,
        phone: customer.phone,
        lastVisitAt: null,
      }));
    }

    const cards = await this.cardsService.getCardsByBusiness(businessId);
    const programCustomerVisits = new Map<string, Date | null>();

    for (const card of cards) {
      if (card.programId === config.programId) {
        programCustomerVisits.set(card.customerId, card.lastVisitAt);
      }
    }

    return eligibleCustomers
      .filter((customer) => programCustomerVisits.has(customer.id))
      .map((customer) => ({
        customerId: customer.id,
        name: customer.name,
        phone: customer.phone,
        lastVisitAt: programCustomerVisits.get(customer.id) ?? null,
      }));
  }

  private async resolveInactiveDays(
    businessId: string,
    eligibleCustomers: Customer[],
    config: CampaignSegmentConfig,
  ): Promise<SegmentRecipient[]> {
    const inactiveDays = config.inactiveDays ?? 30;
    if (inactiveDays < 1) {
      throw new BadRequestError('inactiveDays must be at least 1');
    }

    const cutoff = new Date(this.now().getTime() - inactiveDays * MS_PER_DAY);
    const cards = await this.cardsService.getCardsByBusiness(businessId);

    const latestVisitByCustomer = new Map<string, Date>();
    const customersInProgram = new Set<string>();

    for (const card of cards) {
      if (config.programId && card.programId !== config.programId) {
        continue;
      }
      customersInProgram.add(card.customerId);

      const activityDate = card.lastVisitAt ?? card.createdAt;
      const existing = latestVisitByCustomer.get(card.customerId);
      if (!existing || activityDate.getTime() > existing.getTime()) {
        latestVisitByCustomer.set(card.customerId, activityDate);
      }
    }

    const recipients: SegmentRecipient[] = [];

    for (const customer of eligibleCustomers) {
      if (config.programId && !customersInProgram.has(customer.id)) {
        continue;
      }

      const lastActivity = latestVisitByCustomer.get(customer.id) ?? customer.createdAt;
      if (lastActivity.getTime() <= cutoff.getTime()) {
        recipients.push({
          customerId: customer.id,
          name: customer.name,
          phone: customer.phone,
          lastVisitAt: latestVisitByCustomer.get(customer.id) ?? null,
        });
      }
    }

    return recipients;
  }

  private async resolveNearReward(
    businessId: string,
    eligibleCustomers: Customer[],
    config: CampaignSegmentConfig,
  ): Promise<SegmentRecipient[]> {
    const stampsAway = config.stampsAway ?? 2;
    if (stampsAway < 1) {
      throw new BadRequestError('stampsAway must be at least 1');
    }

    const [programs, cards] = await Promise.all([
      this.programsService.getPublishedPrograms(businessId),
      this.cardsService.getCardsByBusiness(businessId),
    ]);

    const programMap = new Map(
      programs
        .filter((program) => !config.programId || program.id === config.programId)
        .map((program) => [program.id, program]),
    );

    if (programMap.size === 0) {
      return [];
    }

    const eligibleMap = new Map(eligibleCustomers.map((customer) => [customer.id, customer]));
    const bestMatchByCustomer = new Map<
      string,
      { stampsRemaining: number; lastVisitAt: Date | null }
    >();

    for (const card of cards) {
      if (!eligibleMap.has(card.customerId)) {
        continue;
      }

      const program = programMap.get(card.programId);
      if (!program) {
        continue;
      }

      const remaining = program.stampsRequired - card.stamps;
      if (remaining > 0 && remaining <= stampsAway) {
        const existing = bestMatchByCustomer.get(card.customerId);
        if (!existing || remaining < existing.stampsRemaining) {
          bestMatchByCustomer.set(card.customerId, {
            stampsRemaining: remaining,
            lastVisitAt: card.lastVisitAt,
          });
        }
      }
    }

    const recipients: SegmentRecipient[] = [];
    for (const [customerId, match] of bestMatchByCustomer.entries()) {
      const customer = eligibleMap.get(customerId);
      if (customer) {
        recipients.push({
          customerId: customer.id,
          name: customer.name,
          phone: customer.phone,
          lastVisitAt: match.lastVisitAt,
          stampsRemaining: match.stampsRemaining,
        });
      }
    }

    return recipients;
  }
}

export const segmentResolver = new SegmentResolver();
