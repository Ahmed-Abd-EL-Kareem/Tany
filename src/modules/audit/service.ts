import { getTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { generateUuid } from '@/platform/ids.js';
import { auditRepository, type AuditRepository } from './repository.js';
import type { AuditLog } from '@/db/schema/audit.js';

export interface AuditRecordInput {
  action: string;
  target: string;
  metadata?: Record<string, unknown>;
  actorId?: string | null;
  businessId?: string | null;
}

export interface AuditServiceDependencies {
  repository?: AuditRepository;
  getTenantContext?: () => TenantContext | undefined | null;
  idGenerator?: () => string;
}

export class AuditService {
  private repository: AuditRepository;
  private getTenantContext: () => TenantContext | undefined | null;
  private idGenerator: () => string;

  constructor(deps: AuditServiceDependencies = {}) {
    this.repository = deps.repository ?? auditRepository;
    this.getTenantContext = deps.getTenantContext ?? getTenantContext;
    this.idGenerator = deps.idGenerator ?? generateUuid;
  }

  async record(params: AuditRecordInput): Promise<AuditLog> {
    let resolvedActorId = params.actorId;
    let resolvedBusinessId = params.businessId;

    if (resolvedActorId === undefined || resolvedBusinessId === undefined) {
      try {
        const context = this.getTenantContext();
        if (context) {
          if (resolvedActorId === undefined) {
            resolvedActorId = context.userId;
          }
          if (resolvedBusinessId === undefined) {
            resolvedBusinessId =
              context.businessId && context.businessId !== 'platform' ? context.businessId : null;
          }
        }
      } catch {
        // Called outside tenant context
      }
    }

    const entry = {
      id: this.idGenerator(),
      actorId: resolvedActorId === undefined ? 'system' : resolvedActorId,
      businessId: resolvedBusinessId ?? null,
      action: params.action,
      target: params.target,
      metadata: params.metadata ?? {},
      createdAt: new Date(),
    };

    return this.repository.insert(entry);
  }

  async purgeExpiredLogs(
    businessId: string,
    cutoffDate: Date,
    options: { excludeTargets?: string[]; limit?: number } = {},
  ): Promise<number> {
    return this.repository.purgeOlderThan(businessId, cutoffDate, options);
  }
}

export const auditService = new AuditService();

/**
 * Convenience helper to record an audit log using the global auditService singleton.
 */
export async function record(params: AuditRecordInput): Promise<AuditLog> {
  return auditService.record(params);
}
