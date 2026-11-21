import crypto from 'node:crypto';
import { eq, and } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { auditService as defaultAuditService, type AuditService } from '@/modules/audit/service.js';
import { generateUuid } from '@/platform/ids.js';
import {
  BadRequestError,
  NotFoundError,
  ForbiddenError,
} from '@/platform/errors.js';
import type {
  ImpersonateUserInput,
  ImpersonateSessionDto,
  StopImpersonatingDto,
} from './types.js';

export interface ImpersonationServiceDependencies {
  db?: PostgresJsDatabase<typeof schema>;
  auditService?: AuditService;
  tokenGenerator?: () => string;
  idGenerator?: () => string;
}

export class ImpersonationService {
  private db: PostgresJsDatabase<typeof schema>;
  private auditService: AuditService;
  private tokenGenerator: () => string;
  private idGenerator: () => string;

  constructor(deps: ImpersonationServiceDependencies = {}) {
    this.db = deps.db ?? defaultDb;
    this.auditService = deps.auditService ?? defaultAuditService;
    this.tokenGenerator = deps.tokenGenerator ?? (() => crypto.randomBytes(32).toString('hex'));
    this.idGenerator = deps.idGenerator ?? generateUuid;
  }

  async impersonateUser(
    superadminId: string,
    targetUserId: string,
    input: ImpersonateUserInput,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<ImpersonateSessionDto> {
    if (superadminId === targetUserId) {
      throw new BadRequestError('Cannot impersonate yourself');
    }

    // 1. Fetch target user
    const [targetUser] = await this.db
      .select()
      .from(schema.user)
      .where(eq(schema.user.id, targetUserId))
      .limit(1);

    if (!targetUser) {
      throw new NotFoundError(`User not found: ${targetUserId}`);
    }

    if (targetUser.role === 'superadmin') {
      throw new ForbiddenError('Cannot impersonate superadmin accounts');
    }

    if (targetUser.banned) {
      throw new ForbiddenError('Cannot impersonate banned user');
    }

    // 2. Resolve target business organization
    let targetBusinessId: string | null = null;

    if (input.businessId) {
      const [membership] = await this.db
        .select()
        .from(schema.member)
        .where(
          and(
            eq(schema.member.userId, targetUserId),
            eq(schema.member.organizationId, input.businessId),
          ),
        )
        .limit(1);

      if (!membership) {
        throw new BadRequestError('User is not a member of the specified business');
      }

      targetBusinessId = input.businessId;
    } else {
      const [firstMember] = await this.db
        .select({ organizationId: schema.member.organizationId })
        .from(schema.member)
        .where(eq(schema.member.userId, targetUserId))
        .limit(1);

      if (firstMember) {
        targetBusinessId = firstMember.organizationId;
      }
    }

    // 3. Compute expiration & session keys
    const durationMinutes = input.durationMinutes ?? 60;
    const expiresAt = new Date(Date.now() + durationMinutes * 60 * 1000);
    const sessionId = this.idGenerator();
    const sessionToken = this.tokenGenerator();

    // 4. Create time-limited session in schema.session
    await this.db.insert(schema.session).values({
      id: sessionId,
      token: sessionToken,
      userId: targetUserId,
      expiresAt,
      activeOrganizationId: targetBusinessId,
      impersonatedBy: superadminId,
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
    });

    // 5. Mandatory immutable audit log
    await this.auditService.record({
      action: 'admin.impersonate',
      actorId: superadminId,
      target: targetUserId,
      businessId: targetBusinessId,
      metadata: {
        reason: input.reason,
        durationMinutes,
        sessionId,
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
      },
    });

    return {
      sessionToken,
      expiresAt: expiresAt.toISOString(),
      user: {
        id: targetUser.id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
      },
      businessId: targetBusinessId,
    };
  }

  async stopImpersonating(sessionToken: string, actorId: string): Promise<StopImpersonatingDto> {
    const [sessionRecord] = await this.db
      .select()
      .from(schema.session)
      .where(eq(schema.session.token, sessionToken))
      .limit(1);

    if (!sessionRecord || !sessionRecord.impersonatedBy) {
      throw new BadRequestError('Not currently an active impersonation session');
    }

    await this.db.delete(schema.session).where(eq(schema.session.id, sessionRecord.id));

    await this.auditService.record({
      action: 'admin.impersonate.stopped',
      actorId: sessionRecord.impersonatedBy,
      target: sessionRecord.userId,
      businessId: sessionRecord.activeOrganizationId ?? null,
      metadata: {
        sessionId: sessionRecord.id,
        stoppedBy: actorId,
      },
    });

    return {
      success: true,
      message: 'Impersonation session terminated',
    };
  }
}

export const impersonationService = new ImpersonationService();
