import { db, closeDb } from '@/db/client.js';
import { config } from '@/config/env.js';
import { logger } from '@/config/logger.js';
import { seedSuperadmin } from '@/modules/auth/index.js';

export async function runSeed(): Promise<void> {
  logger.info('Starting database seeding...');
  try {
    const result = await seedSuperadmin({
      db,
      email: config.SUPERADMIN_EMAIL,
      password: config.SUPERADMIN_PASSWORD,
    });
    logger.info({ result }, result.message);
  } catch (err) {
    logger.error({ err }, 'Database seeding failed');
    throw err;
  } finally {
    await closeDb();
  }
}

// Execute when invoked directly
runSeed()
  .then(() => {
    process.exit(0);
  })
  .catch(() => {
    process.exit(1);
  });
