import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, closeDb } from '@/db/client.js';
import { config, isPlaceholderSecret } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { seedSuperadmin } from '@/modules/auth/index.js';
import * as schema from '@/db/schema/index.js';
import { generatePrefixedId } from '@/platform/ids.js';

export async function seedPlans(): Promise<void> {
  const baselinePlans: schema.NewPlan[] = [
    {
      id: generatePrefixedId('plan'),
      name: 'Free Trial',
      slug: 'trial',
      description: '14-day free trial with default limits',
      priceEgp: 0,
      billingPeriod: 'monthly',
      limits: {
        maxBranches: 5,
        maxStaff: 10,
        maxPrograms: 5,
        maxMonthlyMessages: 100,
        features: { analytics: true, export: true, customBranding: true },
      },
      isTrial: true,
      isActive: true,
    },
    {
      id: generatePrefixedId('plan'),
      name: 'Starter',
      slug: 'starter',
      description: 'Ideal for single-branch stores',
      priceEgp: 499,
      billingPeriod: 'monthly',
      limits: {
        maxBranches: 1,
        maxStaff: 3,
        maxPrograms: 2,
        maxMonthlyMessages: 500,
        features: { analytics: true, export: true, customBranding: false },
      },
      isTrial: false,
      isActive: true,
    },
    {
      id: generatePrefixedId('plan'),
      name: 'Growth',
      slug: 'growth',
      description: 'For growing businesses with multiple branches',
      priceEgp: 999,
      billingPeriod: 'monthly',
      limits: {
        maxBranches: 5,
        maxStaff: 15,
        maxPrograms: 5,
        maxMonthlyMessages: 5000,
        features: { analytics: true, export: true, customBranding: true },
      },
      isTrial: false,
      isActive: true,
    },
    {
      id: generatePrefixedId('plan'),
      name: 'Enterprise',
      slug: 'enterprise',
      description: 'Unlimited capacity and priority support for large chains',
      priceEgp: 2499,
      billingPeriod: 'monthly',
      limits: {
        maxBranches: -1,
        maxStaff: -1,
        maxPrograms: -1,
        maxMonthlyMessages: -1,
        features: {
          analytics: true,
          export: true,
          customBranding: true,
          prioritySupport: true,
        },
      },
      isTrial: false,
      isActive: true,
    },
  ];

  for (const plan of baselinePlans) {
    await db.insert(schema.plans).values(plan).onConflictDoNothing({ target: schema.plans.slug });
  }

  logger.info('Baseline plans seeded successfully');
}

export function assertSafeSeedPassword(password: string, nodeEnv: string): void {
  if (!password || typeof password !== 'string' || password.trim().length < 8) {
    throw new Error('SUPERADMIN_PASSWORD must be at least 8 characters long');
  }
  if (isPlaceholderSecret(password)) {
    if (nodeEnv !== 'development') {
      throw new Error(
        `Refusing to seed superadmin with a placeholder SUPERADMIN_PASSWORD when NODE_ENV="${nodeEnv}". Set an explicit non-placeholder SUPERADMIN_PASSWORD.`,
      );
    }
    logger.warn(
      'Seeding superadmin with a development placeholder password; never use this password outside local development.',
    );
  }
}

export async function runSeed(): Promise<void> {
  logger.info('Starting database seeding...');
  assertSafeSeedPassword(config.SUPERADMIN_PASSWORD, config.NODE_ENV);
  try {
    const result = await seedSuperadmin({
      db,
      email: config.SUPERADMIN_EMAIL,
      password: config.SUPERADMIN_PASSWORD,
    });
    logger.info({ result }, result.message);

    await seedPlans();
  } catch (err) {
    logger.error({ err }, 'Database seeding failed');
    throw err;
  } finally {
    await closeDb();
  }
}

export function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    const currentFilePath = fileURLToPath(import.meta.url);
    const invokedFilePath = path.resolve(process.argv[1]);
    if (process.platform === 'win32') {
      return currentFilePath.toLowerCase() === invokedFilePath.toLowerCase();
    }
    return currentFilePath === invokedFilePath;
  } catch {
    return false;
  }
}

// Execute when invoked directly
if (isMainModule()) {
  runSeed()
    .then(() => {
      process.exit(0);
    })
    .catch(() => {
      process.exit(1);
    });
}
