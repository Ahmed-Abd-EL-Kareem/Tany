import { eq } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { ConflictError } from '@/platform/errors.js';
import { generateUuid } from '@/platform/ids.js';
import { generateSlug } from './slug.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { RegisterBusinessInput, RegisterBusinessResponse } from './schemas.js';

export interface RegisterBusinessDependencies {
  db?: PostgresJsDatabase<typeof schema>;
  eventBus?: TypedEventBus;
}

export async function registerBusiness(
  input: RegisterBusinessInput,
  deps: RegisterBusinessDependencies = {},
): Promise<RegisterBusinessResponse> {
  const db = deps.db ?? defaultDb;
  const eventBus = deps.eventBus ?? defaultEventBus;

  const email = input.email.trim().toLowerCase();
  const businessName = input.businessName.trim();
  const ownerName = input.ownerName.trim();

  // Run atomic creation in a single transaction
  const result = await db.transaction(async (tx) => {
    // 1. Ensure user email does not already exist
    const [existingUser] = await tx
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1);

    if (existingUser) {
      throw new ConflictError('An account with this email already exists');
    }

    // 2. Resolve unique slug across organizations and businesses
    const slug = await generateSlug(businessName, async (candidateSlug) => {
      const [existingOrg] = await tx
        .select({ id: schema.organization.id })
        .from(schema.organization)
        .where(eq(schema.organization.slug, candidateSlug))
        .limit(1);

      if (existingOrg) return true;

      const [existingBiz] = await tx
        .select({ id: schema.businesses.id })
        .from(schema.businesses)
        .where(eq(schema.businesses.slug, candidateSlug))
        .limit(1);

      return Boolean(existingBiz);
    });

    // 3. Hash owner password
    const hashedPassword = await hashPassword(input.password);

    const userId = generateUuid();
    const accountId = generateUuid();
    const businessId = generateUuid();
    const memberId = generateUuid();
    const branchId = generateUuid();

    // 4. Create user
    const [createdUser] = await tx
      .insert(schema.user)
      .values({
        id: userId,
        name: ownerName,
        email,
        emailVerified: false,
        role: 'user',
        banned: false,
      })
      .returning();

    // 5. Create credential account for Better Auth
    await tx.insert(schema.account).values({
      id: accountId,
      accountId: userId,
      providerId: 'credential',
      userId,
      password: hashedPassword,
    });

    // 6. Create organization (Shop = Organization)
    await tx.insert(schema.organization).values({
      id: businessId,
      name: businessName,
      slug,
    });

    // 7. Add owner as member with 'owner' role
    await tx.insert(schema.member).values({
      id: memberId,
      organizationId: businessId,
      userId,
      role: 'owner',
    });

    // 8. Create business record
    const [createdBiz] = await tx
      .insert(schema.businesses)
      .values({
        id: businessId,
        name: businessName,
        slug,
        status: 'active',
        contactEmail: email,
      })
      .returning();

    // 9. Create initial default branch
    const [createdBranch] = await tx
      .insert(schema.branches)
      .values({
        id: branchId,
        businessId,
        name: 'الفرع الرئيسي',
        slug: 'main',
        isActive: true,
      })
      .returning();

    return {
      createdUser,
      createdBiz,
      createdBranch,
    };
  });

  // 10. Emit domain event AFTER transaction has safely committed
  await eventBus.emit('business.registered', {
    businessId: result.createdBiz.id,
    ownerId: result.createdUser.id,
    name: result.createdBiz.name,
    slug: result.createdBiz.slug,
  });

  return {
    data: {
      user: {
        id: result.createdUser.id,
        name: result.createdUser.name,
        email: result.createdUser.email,
        role: result.createdUser.role,
      },
      business: {
        id: result.createdBiz.id,
        name: result.createdBiz.name,
        slug: result.createdBiz.slug,
        status: result.createdBiz.status,
      },
      branch: {
        id: result.createdBranch.id,
        name: result.createdBranch.name,
        slug: result.createdBranch.slug,
      },
    },
  };
}
