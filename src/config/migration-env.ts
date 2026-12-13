import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: process.env.ENV_FILE || '.env' });

const ALLOWED_PROD_SSL_MODES = new Set(['require', 'verify-full', 'verify-ca']);

function hasValidPostgresSsl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return false;
    }
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    return Boolean(sslMode && ALLOWED_PROD_SSL_MODES.has(sslMode));
  } catch {
    return false;
  }
}

export const migrationEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().optional(),
    ),
    DATABASE_URL_UNPOOLED: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().optional(),
    ),
  })
  .superRefine((env, ctx) => {
    const targetUrl = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
    if (!targetUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL or DATABASE_URL_UNPOOLED is required to run migrations',
      });
      return;
    }

    if (env.NODE_ENV === 'production' && !hasValidPostgresSsl(targetUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [env.DATABASE_URL_UNPOOLED ? 'DATABASE_URL_UNPOOLED' : 'DATABASE_URL'],
        message:
          'Migration database URL must be a valid postgres/postgresql URL with sslmode=require (or verify-full/verify-ca) in production',
      });
    }
  });

export type MigrationEnv = z.infer<typeof migrationEnvSchema> & { targetDatabaseUrl: string };

export function parseMigrationEnv(rawEnv: Record<string, unknown> = process.env): MigrationEnv {
  const result = migrationEnvSchema.safeParse(rawEnv);

  if (!result.success) {
    const errorMessages = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Migration environment validation failed:\n${errorMessages}`);
  }

  const targetDatabaseUrl = (result.data.DATABASE_URL_UNPOOLED || result.data.DATABASE_URL)!;
  return {
    ...result.data,
    targetDatabaseUrl,
  };
}

export function getMigrationDatabaseUrl(rawEnv: Record<string, unknown> = process.env): string {
  return parseMigrationEnv(rawEnv).targetDatabaseUrl;
}
