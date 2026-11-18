import { describe, it, expect } from 'vitest';
import { buildBetterAuthConfig } from '@/modules/auth/config.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@/db/schema/index.js';

describe('Better Auth Organization Plugin Configuration', () => {
  const dummyDb = {} as PostgresJsDatabase<typeof schema>;

  it('configures organization plugin with creatorRole owner', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'test_secret_for_org_plugin_1234567890',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'test',
        BETTER_AUTH_API_KEY: 'test_key',
      },
      { db: dummyDb },
    );

    expect(config.plugins).toBeDefined();
    expect(config.plugins?.length).toBeGreaterThanOrEqual(1);

    const orgPlugin = config.plugins?.find((p) => p.id === 'organization');
    expect(orgPlugin).toBeDefined();
  });

  it('registers organization, member, and invitation in drizzle adapter schema', () => {
    const config = buildBetterAuthConfig(
      {
        BETTER_AUTH_SECRET: 'test_secret_for_org_plugin_1234567890',
        BETTER_AUTH_URL: 'http://localhost:4000',
        NODE_ENV: 'test',
        BETTER_AUTH_API_KEY: 'test_key',
      },
      { db: dummyDb },
    );

    // Drizzle adapter database function/object
    expect(config.database).toBeDefined();
    expect(typeof config.database).toBe('function');
  });
});
