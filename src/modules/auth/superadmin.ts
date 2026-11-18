import { eq } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { BadRequestError } from '@/platform/errors.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';
import crypto from 'node:crypto';

export interface SeedSuperadminOptions {
  db: PostgresJsDatabase<typeof schema>;
  email: string;
  password: string;
  name?: string;
}

export interface SeedSuperadminResult {
  created: boolean;
  userId: string;
  message: string;
}

export function validateSuperadminPassword(password: string): void {
  if (!password || typeof password !== 'string' || password.trim().length < 8) {
    throw new BadRequestError(
      'Superadmin password must be at least 8 characters long and cannot be empty',
    );
  }
}

export async function seedSuperadmin(
  options: SeedSuperadminOptions,
): Promise<SeedSuperadminResult> {
  const { db, email, password, name = 'Platform Superadmin' } = options;

  validateSuperadminPassword(password);

  // Check if user with email exists
  const [existingUser] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);

  if (existingUser) {
    // If exists but role is not superadmin, elevate it
    if (existingUser.role !== 'superadmin') {
      await db
        .update(schema.user)
        .set({ role: 'superadmin', updatedAt: new Date() })
        .where(eq(schema.user.id, existingUser.id));

      return {
        created: false,
        userId: existingUser.id,
        message: `Existing user ${email} updated with superadmin role`,
      };
    }

    return {
      created: false,
      userId: existingUser.id,
      message: `Superadmin ${email} already exists`,
    };
  }

  const userId = crypto.randomUUID();
  const hashedPassword = await hashPassword(password);

  await db.transaction(async (tx) => {
    await tx.insert(schema.user).values({
      id: userId,
      name,
      email,
      emailVerified: true,
      role: 'superadmin',
      banned: false,
    });

    await tx.insert(schema.account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: hashedPassword,
    });
  });

  return {
    created: true,
    userId,
    message: `Superadmin ${email} created successfully`,
  };
}
