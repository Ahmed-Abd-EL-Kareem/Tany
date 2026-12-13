import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { NotFoundError, BadRequestError } from '@/platform/errors.js';
import { generatePrefixedId } from '@/platform/ids.js';
import { buildPaginationMeta, type PaginationMeta } from '@/platform/pagination.js';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { logger } from '@/config/logger.js';
import { getJobRunner, PostgresJobRunner, enqueueJobTx } from '@/platform/job-runner.js';
import { campaignsRepository, type CampaignsRepository } from './repository.js';
import { segmentResolver as defaultSegmentResolver, type SegmentResolver } from './segments.js';
import {
  campaignSendingWorker as defaultWorker,
  type CampaignSendingWorker,
  type CampaignQuotaChecker,
} from './worker.js';
import { subscriptionPlanLimitChecker as defaultQuotaChecker } from '@/modules/subscriptions/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type {
  Campaign,
  CampaignSend,
  CampaignSegmentConfig,
  CampaignSegmentType,
} from '@/db/schema/campaigns.js';
import type { CampaignAudiencePreviewResult, SegmentRecipient } from './types.js';
import type {
  CreateCampaignInput,
  UpdateCampaignInput,
  ListCampaignsQuery,
  ListCampaignSendsQuery,
} from './schemas.js';

export interface CampaignsServiceDependencies {
  db?: PostgresJsDatabase<typeof schema>;
  repository?: CampaignsRepository;
  segmentResolver?: SegmentResolver;
  worker?: CampaignSendingWorker;
  quotaChecker?: CampaignQuotaChecker;
  getTenantContext?: () => TenantContext;
  idGenerator?: () => string;
  sendIdGenerator?: () => string;
  now?: () => Date;
}

function assertValidSegmentConfig(
  segmentType: CampaignSegmentType,
  segmentConfig: CampaignSegmentConfig,
): void {
  if (segmentType === 'inactive_days') {
    if (segmentConfig.inactiveDays === undefined || segmentConfig.inactiveDays < 1) {
      throw new BadRequestError('inactiveDays (>= 1) is required for inactive_days segment');
    }
  }
  if (segmentType === 'near_reward' && segmentConfig.stampsAway !== undefined) {
    if (segmentConfig.stampsAway < 1 || segmentConfig.stampsAway > 10) {
      throw new BadRequestError('stampsAway must be between 1 and 10');
    }
  }
}

export class CampaignsService {
  private db: PostgresJsDatabase<typeof schema>;
  private repository: CampaignsRepository;
  private segmentResolver: SegmentResolver;
  private worker: CampaignSendingWorker;
  private quotaChecker: CampaignQuotaChecker;
  private getTenantContext: () => TenantContext;
  private idGenerator: () => string;
  private sendIdGenerator: () => string;
  private now: () => Date;

  constructor(deps: CampaignsServiceDependencies = {}) {
    this.db = deps.db ?? defaultDb;
    this.repository = deps.repository ?? campaignsRepository;
    this.segmentResolver = deps.segmentResolver ?? defaultSegmentResolver;
    this.worker = deps.worker ?? defaultWorker;
    this.quotaChecker = deps.quotaChecker ?? defaultQuotaChecker;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
    this.idGenerator = deps.idGenerator ?? (() => generatePrefixedId('cmp'));
    this.sendIdGenerator = deps.sendIdGenerator ?? (() => generatePrefixedId('snd'));
    this.now = deps.now ?? (() => new Date());
  }

  async listCampaigns(
    query: ListCampaignsQuery,
  ): Promise<{ data: Campaign[]; meta: PaginationMeta }> {
    const context = this.getTenantContext();

    const { items, total } = await this.repository.list(context.businessId, {
      status: query.status,
      page: query.page,
      limit: query.limit,
    });

    return {
      data: items,
      meta: buildPaginationMeta(total, { page: query.page, limit: query.limit }),
    };
  }

  async getCampaign(id: string): Promise<Campaign> {
    const context = this.getTenantContext();
    const campaign = await this.repository.findById(context.businessId, id);

    if (!campaign) {
      throw new NotFoundError('Campaign not found');
    }

    return campaign;
  }

  async createCampaign(input: CreateCampaignInput): Promise<Campaign> {
    const context = this.getTenantContext();
    const segmentType = input.segmentType ?? 'all';
    const segmentConfig = input.segmentConfig ?? {};

    assertValidSegmentConfig(segmentType, segmentConfig);

    return this.repository.create({
      id: this.idGenerator(),
      businessId: context.businessId,
      name: input.name.trim(),
      message: input.message.trim(),
      channel: input.channel ?? 'whatsapp',
      templateName: input.templateName ?? null,
      templateLanguage: input.templateLanguage ?? null,
      templateComponents: input.templateComponents ?? null,
      segmentType,
      segmentConfig,
      status: 'draft',
      createdBy: context.userId,
    });
  }

  async updateCampaign(id: string, input: UpdateCampaignInput): Promise<Campaign> {
    const context = this.getTenantContext();
    const existing = await this.getCampaign(id);

    if (existing.status !== 'draft') {
      throw new BadRequestError('Only draft campaigns can be edited');
    }

    const nextSegmentType = input.segmentType ?? existing.segmentType;
    const nextSegmentConfig = input.segmentConfig ?? existing.segmentConfig;
    assertValidSegmentConfig(nextSegmentType, nextSegmentConfig);

    const updated = await this.repository.update(context.businessId, id, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.message !== undefined ? { message: input.message.trim() } : {}),
      ...(input.channel !== undefined ? { channel: input.channel } : {}),
      ...(input.templateName !== undefined ? { templateName: input.templateName } : {}),
      ...(input.templateLanguage !== undefined ? { templateLanguage: input.templateLanguage } : {}),
      ...(input.templateComponents !== undefined
        ? { templateComponents: input.templateComponents }
        : {}),
      ...(input.segmentType !== undefined ? { segmentType: input.segmentType } : {}),
      ...(input.segmentConfig !== undefined ? { segmentConfig: input.segmentConfig } : {}),
    });

    if (!updated) {
      throw new NotFoundError('Campaign not found');
    }

    return updated;
  }

  async deleteCampaign(id: string): Promise<void> {
    const context = this.getTenantContext();
    const existing = await this.getCampaign(id);

    if (existing.status !== 'draft' && existing.status !== 'cancelled') {
      throw new BadRequestError('Only draft or cancelled campaigns can be deleted');
    }

    const deleted = await this.repository.delete(context.businessId, id);
    if (!deleted) {
      throw new NotFoundError('Campaign not found');
    }
  }

  async scheduleCampaign(id: string, scheduledAtIso: string): Promise<Campaign> {
    const context = this.getTenantContext();
    const existing = await this.getCampaign(id);

    if (existing.status !== 'draft' && existing.status !== 'scheduled') {
      throw new BadRequestError('Only draft or scheduled campaigns can be scheduled');
    }

    const scheduledDate = new Date(scheduledAtIso);
    if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= this.now().getTime()) {
      throw new BadRequestError('scheduledAt must be a future date and time');
    }

    const updated = await this.repository.update(context.businessId, id, {
      status: 'scheduled',
      scheduledAt: scheduledDate,
    });

    if (!updated) {
      throw new NotFoundError('Campaign not found');
    }

    return updated;
  }

  async cancelCampaign(id: string): Promise<Campaign> {
    const context = this.getTenantContext();
    const existing = await this.getCampaign(id);

    if (existing.status !== 'draft' && existing.status !== 'scheduled') {
      throw new BadRequestError('Only draft or scheduled campaigns can be cancelled');
    }

    const updated = await this.repository.update(context.businessId, id, {
      status: 'cancelled',
      scheduledAt: null,
    });

    if (!updated) {
      throw new NotFoundError('Campaign not found');
    }

    return updated;
  }

  async previewAudience(id: string, sampleLimit = 10): Promise<CampaignAudiencePreviewResult> {
    const context = this.getTenantContext();
    const existing = await this.getCampaign(id);

    const recipients = await this.segmentResolver.resolveAudience(
      context.businessId,
      existing.segmentType,
      existing.segmentConfig,
    );

    return {
      campaignId: existing.id,
      segmentType: existing.segmentType,
      totalCount: recipients.length,
      sample: recipients.slice(0, sampleLimit),
    };
  }

  async sendCampaign(id: string): Promise<Campaign> {
    const context = this.getTenantContext();
    const existing = await this.getCampaign(id);

    if (existing.status !== 'draft' && existing.status !== 'scheduled') {
      throw new BadRequestError('Only draft or scheduled campaigns can be sent');
    }

    const recipients = await this.segmentResolver.resolveAudience(
      context.businessId,
      existing.segmentType,
      existing.segmentConfig,
    );

    if (recipients.length === 0) {
      throw new BadRequestError('No eligible consenting recipients found for this campaign');
    }

    // Enforce monthly message quota before launching campaign
    await this.quotaChecker.checkMessageQuota(context.businessId, recipients.length, this.now());

    const updated = await this.queueRecipients(existing, recipients);
    if (!updated) {
      throw new NotFoundError('Campaign not found');
    }

    return updated;
  }

  async listCampaignSends(
    id: string,
    query: ListCampaignSendsQuery,
  ): Promise<{ data: CampaignSend[]; meta: PaginationMeta }> {
    const context = this.getTenantContext();
    await this.getCampaign(id);

    const { items, total } = await this.repository.listSends(context.businessId, id, {
      status: query.status,
      page: query.page,
      limit: query.limit,
    });

    return {
      data: items,
      meta: buildPaginationMeta(total, { page: query.page, limit: query.limit }),
    };
  }

  async processDueScheduledCampaigns(now: Date = this.now()): Promise<number> {
    const dueCampaigns = await this.repository.findDueScheduledCampaigns(now);
    let launched = 0;

    for (const campaign of dueCampaigns) {
      const recipients = await this.segmentResolver.resolveAudience(
        campaign.businessId,
        campaign.segmentType,
        campaign.segmentConfig,
      );

      if (recipients.length === 0) {
        await this.repository.update(campaign.businessId, campaign.id, {
          status: 'completed',
          totalRecipients: 0,
          sentAt: now,
        });
        continue;
      }

      await this.queueRecipients(campaign, recipients);
      launched += 1;
    }

    return launched;
  }

  private async queueRecipients(
    campaign: Campaign,
    recipients: SegmentRecipient[],
  ): Promise<Campaign | null> {
    const runner = getJobRunner();

    const executeQueue = async (client?: PostgresJsDatabase<typeof schema>) => {
      await this.repository.createPendingSends(
        recipients.map((r) => ({
          id: this.sendIdGenerator(),
          businessId: campaign.businessId,
          campaignId: campaign.id,
          customerId: r.customerId,
          phone: r.phone,
          channel: campaign.channel,
          status: 'pending' as const,
        })),
        client,
      );

      const updated = await this.repository.update(campaign.businessId, campaign.id, {
        status: 'sending',
        totalRecipients: recipients.length,
        scheduledAt: null,
      });

      // Transactional Outbox: insert into backgroundJobs atomically when using postgres runner (TNY-042)
      if (
        runner.backend === 'postgres' &&
        client &&
        typeof (client as { insert?: unknown }).insert === 'function'
      ) {
        await enqueueJobTx(client, 'campaign.send', {
          businessId: campaign.businessId,
          campaignId: campaign.id,
        });
      }

      return updated;
    };

    let updated: Campaign | null = null;
    if (typeof this.db?.transaction === 'function') {
      updated = await this.db.transaction(async (tx) => {
        return executeQueue(tx as unknown as PostgresJsDatabase<typeof schema>);
      });
    } else {
      updated = await executeQueue();
    }

    // Post-commit kick or fallback enqueue
    if (runner.backend === 'postgres' && runner instanceof PostgresJobRunner) {
      runner.kick();
    } else {
      this.worker.enqueue(campaign.businessId, campaign.id);
    }

    return updated;
  }

  /**
   * Reconciles stranded campaigns: finds campaigns stuck in 'sending'
   * that still have deliverable work and ensures an active background job exists (TNY-027, TNY-042).
   */
  async reconcileStrandedCampaigns(now: Date = this.now()): Promise<number> {
    const sendingCampaigns = await this.repository.listSendingCampaigns();
    const runner = getJobRunner();
    let reconciled = 0;

    for (const campaign of sendingCampaigns) {
      const hasWork = await this.repository.hasRemainingWork(campaign.businessId, campaign.id);
      if (!hasWork) {
        if (typeof this.repository.reconcileCampaignCounters === 'function') {
          await this.repository.reconcileCampaignCounters(campaign.businessId, campaign.id);
        }
        await this.repository.updateSendProgress(campaign.businessId, campaign.id, {
          status: 'completed',
          sentAt: now,
        });
        reconciled += 1;
        continue;
      }

      if (runner.backend === 'postgres') {
        // Check if there is an active background job in backgroundJobs
        const activeJobs = await this.db
          .select()
          .from(schema.backgroundJobs)
          .where(
            and(
              eq(schema.backgroundJobs.type, 'campaign.send'),
              inArray(schema.backgroundJobs.status, ['pending', 'processing']),
              sql`${schema.backgroundJobs.payload}->>'campaignId' = ${campaign.id}`,
            ),
          )
          .limit(1);

        if (activeJobs.length === 0) {
          logger.info(
            { campaignId: campaign.id },
            'Re-enqueuing stranded campaign without active job',
          );
          this.worker.enqueue(campaign.businessId, campaign.id);
          reconciled += 1;
        }
      } else {
        logger.info(
          { campaignId: campaign.id, backend: runner.backend },
          'Re-enqueuing stranded campaign for runner backend',
        );
        this.worker.enqueue(campaign.businessId, campaign.id);
        reconciled += 1;
      }
    }

    return reconciled;
  }
}

export const campaignsService = new CampaignsService();
