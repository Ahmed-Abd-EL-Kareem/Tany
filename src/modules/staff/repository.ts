import { eq, and, count, desc } from 'drizzle-orm';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import type { StaffProfileDto } from './schemas.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export interface ListStaffFilter {
  branchIds?: string[];
  role?: 'manager' | 'employee';
  isActive?: boolean;
  page: number;
  limit: number;
}

export interface StaffRepositoryDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export class StaffRepository {
  private db: PostgresJsDatabase<typeof schema>;

  constructor(deps: StaffRepositoryDependencies = {}) {
    this.db = deps.db ?? defaultDb;
  }

  async findById(businessId: string, staffId: string): Promise<StaffProfileDto | null> {
    const [row] = await this.db
      .select({
        id: schema.staffProfiles.id,
        businessId: schema.staffProfiles.businessId,
        userId: schema.staffProfiles.userId,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.staffProfiles.role,
        branchIds: schema.staffProfiles.branchIds,
        dailyStampLimit: schema.staffProfiles.dailyStampLimit,
        isActive: schema.staffProfiles.isActive,
        createdAt: schema.staffProfiles.createdAt,
        updatedAt: schema.staffProfiles.updatedAt,
      })
      .from(schema.staffProfiles)
      .innerJoin(schema.user, eq(schema.staffProfiles.userId, schema.user.id))
      .where(
        and(eq(schema.staffProfiles.id, staffId), eq(schema.staffProfiles.businessId, businessId)),
      )
      .limit(1);

    return (row as StaffProfileDto) ?? null;
  }

  async findByUserId(businessId: string, userId: string): Promise<StaffProfileDto | null> {
    const [row] = await this.db
      .select({
        id: schema.staffProfiles.id,
        businessId: schema.staffProfiles.businessId,
        userId: schema.staffProfiles.userId,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.staffProfiles.role,
        branchIds: schema.staffProfiles.branchIds,
        dailyStampLimit: schema.staffProfiles.dailyStampLimit,
        isActive: schema.staffProfiles.isActive,
        createdAt: schema.staffProfiles.createdAt,
        updatedAt: schema.staffProfiles.updatedAt,
      })
      .from(schema.staffProfiles)
      .innerJoin(schema.user, eq(schema.staffProfiles.userId, schema.user.id))
      .where(
        and(
          eq(schema.staffProfiles.userId, userId),
          eq(schema.staffProfiles.businessId, businessId),
        ),
      )
      .limit(1);

    return (row as StaffProfileDto) ?? null;
  }

  async findUserByEmail(email: string): Promise<schema.User | null> {
    const [found] = await this.db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1);

    return found ?? null;
  }

  async createStaffTransaction(data: {
    userId: string;
    staffId: string;
    memberId: string;
    accountId?: string;
    businessId: string;
    name: string;
    email: string;
    hashedPassword?: string;
    role: 'manager' | 'employee';
    branchIds: string[];
    dailyStampLimit: number;
    existingUser: boolean;
  }): Promise<StaffProfileDto> {
    return this.db.transaction(async (tx) => {
      if (!data.existingUser) {
        // 1. Create user
        await tx.insert(schema.user).values({
          id: data.userId,
          name: data.name,
          email: data.email,
          role: 'user',
          emailVerified: true,
        });

        // 2. Create credential account
        if (data.accountId && data.hashedPassword) {
          await tx.insert(schema.account).values({
            id: data.accountId,
            accountId: data.userId,
            providerId: 'credential',
            userId: data.userId,
            password: data.hashedPassword,
          });
        }
      }

      // 3. Add organization member
      await tx.insert(schema.member).values({
        id: data.memberId,
        organizationId: data.businessId,
        userId: data.userId,
        role: data.role,
      });

      // 4. Create staff_profiles
      const [createdProfile] = await tx
        .insert(schema.staffProfiles)
        .values({
          id: data.staffId,
          businessId: data.businessId,
          userId: data.userId,
          role: data.role,
          branchIds: data.branchIds,
          dailyStampLimit: data.dailyStampLimit,
          isActive: true,
        })
        .returning();

      return {
        id: createdProfile.id,
        businessId: createdProfile.businessId,
        userId: createdProfile.userId,
        name: data.name,
        email: data.email,
        role: createdProfile.role as 'manager' | 'employee',
        branchIds: createdProfile.branchIds,
        dailyStampLimit: createdProfile.dailyStampLimit,
        isActive: createdProfile.isActive,
        createdAt: createdProfile.createdAt,
        updatedAt: createdProfile.updatedAt,
      };
    });
  }

  async update(
    businessId: string,
    staffId: string,
    data: {
      name?: string;
      role?: 'manager' | 'employee';
      branchIds?: string[];
      dailyStampLimit?: number;
      isActive?: boolean;
    },
  ): Promise<StaffProfileDto | null> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(schema.staffProfiles)
        .where(
          and(
            eq(schema.staffProfiles.id, staffId),
            eq(schema.staffProfiles.businessId, businessId),
          ),
        )
        .limit(1);

      if (!current) {
        return null;
      }

      // Update user name if provided
      if (data.name) {
        await tx
          .update(schema.user)
          .set({ name: data.name, updatedAt: new Date() })
          .where(eq(schema.user.id, current.userId));
      }

      // Update member role if role changed
      if (data.role && data.role !== current.role) {
        await tx
          .update(schema.member)
          .set({ role: data.role })
          .where(
            and(
              eq(schema.member.organizationId, businessId),
              eq(schema.member.userId, current.userId),
            ),
          );
      }

      const updateData: Partial<schema.StaffProfile> = {
        updatedAt: new Date(),
      };
      if (data.role !== undefined) updateData.role = data.role;
      if (data.branchIds !== undefined) updateData.branchIds = data.branchIds;
      if (data.dailyStampLimit !== undefined) updateData.dailyStampLimit = data.dailyStampLimit;
      if (data.isActive !== undefined) updateData.isActive = data.isActive;

      const [updated] = await tx
        .update(schema.staffProfiles)
        .set(updateData)
        .where(eq(schema.staffProfiles.id, staffId))
        .returning();

      const [userRecord] = await tx
        .select({ name: schema.user.name, email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, current.userId))
        .limit(1);

      return {
        id: updated.id,
        businessId: updated.businessId,
        userId: updated.userId,
        name: userRecord?.name ?? '',
        email: userRecord?.email ?? '',
        role: updated.role as 'manager' | 'employee',
        branchIds: updated.branchIds,
        dailyStampLimit: updated.dailyStampLimit,
        isActive: updated.isActive,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      };
    });
  }

  async updatePassword(userId: string, hashedPassword: string): Promise<void> {
    await this.db
      .update(schema.account)
      .set({
        password: hashedPassword,
        updatedAt: new Date(),
      })
      .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, 'credential')));
  }

  async revokeSessions(userId: string, businessId?: string): Promise<void> {
    if (businessId) {
      await this.db
        .delete(schema.session)
        .where(
          and(
            eq(schema.session.userId, userId),
            eq(schema.session.activeOrganizationId, businessId),
          ),
        );
      return;
    }

    await this.db.delete(schema.session).where(eq(schema.session.userId, userId));
  }

  async countUserMemberships(userId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(schema.member)
      .where(eq(schema.member.userId, userId));

    return res ? Number(res.total) : 0;
  }

  async findUserRole(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1);

    return row?.role ?? null;
  }

  async countActive(businessId: string): Promise<number> {
    const [res] = await this.db
      .select({ total: count() })
      .from(schema.staffProfiles)
      .where(
        and(
          eq(schema.staffProfiles.businessId, businessId),
          eq(schema.staffProfiles.isActive, true),
        ),
      );

    return res ? Number(res.total) : 0;
  }

  async list(
    businessId: string,
    filters: ListStaffFilter,
  ): Promise<{ items: StaffProfileDto[]; total: number }> {
    const conditions = [eq(schema.staffProfiles.businessId, businessId)];

    if (filters.isActive !== undefined) {
      conditions.push(eq(schema.staffProfiles.isActive, filters.isActive));
    }

    if (filters.role) {
      conditions.push(eq(schema.staffProfiles.role, filters.role));
    }

    const whereClause = and(...conditions);
    const offset = (Math.max(1, filters.page) - 1) * filters.limit;

    const [countResult] = await this.db
      .select({ total: count() })
      .from(schema.staffProfiles)
      .where(whereClause);

    const total = countResult ? Number(countResult.total) : 0;

    const rows = await this.db
      .select({
        id: schema.staffProfiles.id,
        businessId: schema.staffProfiles.businessId,
        userId: schema.staffProfiles.userId,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.staffProfiles.role,
        branchIds: schema.staffProfiles.branchIds,
        dailyStampLimit: schema.staffProfiles.dailyStampLimit,
        isActive: schema.staffProfiles.isActive,
        createdAt: schema.staffProfiles.createdAt,
        updatedAt: schema.staffProfiles.updatedAt,
      })
      .from(schema.staffProfiles)
      .innerJoin(schema.user, eq(schema.staffProfiles.userId, schema.user.id))
      .where(whereClause)
      .orderBy(desc(schema.staffProfiles.createdAt))
      .limit(filters.limit)
      .offset(offset);

    // If filter contains allowed branchIds (for manager scoping), filter matches in-memory or by branch
    let items = rows as StaffProfileDto[];
    if (filters.branchIds && filters.branchIds.length > 0) {
      items = items.filter((staff) =>
        staff.branchIds.some((bId) => filters.branchIds?.includes(bId)),
      );
    }

    return { items, total };
  }
}

export const staffRepository = new StaffRepository();
