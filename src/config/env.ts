import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env file for local development (or ENV_FILE when explicitly specified)
dotenv.config({ path: process.env.ENV_FILE || '.env' });

const ALLOWED_PROD_SSL_MODES = new Set(['require', 'verify-full', 'verify-ca']);
const PLACEHOLDER_SECRET_PREFIXES = ['replace_with_', 'tany_development_', 'change_me_'];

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

function isTlsRedisUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'rediss:';
  } catch {
    return false;
  }
}

export function isPlaceholderSecret(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return PLACEHOLDER_SECRET_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    API_BASE_URL: z.string().url().default('http://localhost:4000'),
    APP_BASE_URL: z.string().url().default('http://localhost:3000'),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    DATABASE_URL: z
      .string({ error: 'DATABASE_URL is required' })
      .min(1, 'DATABASE_URL is required'),
    DATABASE_URL_UNPOOLED: z.string().optional(),
    REDIS_URL: z.string({ error: 'REDIS_URL is required' }).min(1, 'REDIS_URL is required'),

    BETTER_AUTH_SECRET: z
      .string({ error: 'BETTER_AUTH_SECRET is required' })
      .min(16, 'BETTER_AUTH_SECRET must be at least 16 characters'),
    BETTER_AUTH_URL: z.string().url().default('http://localhost:4000'),
    BETTER_AUTH_API_KEY: z.string().optional(),
    CARD_TOKEN_SECRET: z
      .string({ error: 'CARD_TOKEN_SECRET is required' })
      .min(16, 'CARD_TOKEN_SECRET must be at least 16 characters'),

    SUPERADMIN_EMAIL: z.string().email().default('admin@tany.local'),
    SUPERADMIN_PASSWORD: z.string().min(8).default('change_me_superadmin_password_123!'),

    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
    RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),
    STAMP_COOLDOWN_SECONDS: z.coerce.number().int().nonnegative().default(60),

    ANOMALY_RAPID_STAMP_MAX: z.coerce.number().int().positive().default(5),
    ANOMALY_RAPID_STAMP_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    LOCKOUT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),

    MESSAGING_PROVIDER: z
      .enum(['console', 'waha', 'baileys', 'openwa', 'cloudapi', 'manual'])
      .default('console'),
    OTP_MESSAGING_PROVIDER: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.enum(['cloudapi', 'console', 'waha', 'baileys', 'openwa', 'manual', 'memory']).optional(),
    ),
    WHATSAPP_CLOUD_API_TOKEN: z.string().optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    WHATSAPP_APP_SECRET: z.string().optional(),
    WHATSAPP_VERIFY_TOKEN: z.string().optional(),
    WHATSAPP_GRAPH_API_VERSION: z.string().default('v22.0'),
    WHATSAPP_OTP_TEMPLATE_NAME: z.string().trim().min(1).default('tany_otp_auth'),
    WHATSAPP_OTP_TEMPLATE_LANGUAGE: z.string().trim().min(1).default('ar'),
    WAHA_BASE_URL: z.string().optional(),
    WAHA_API_KEY: z.string().optional(),
    OPENWA_BASE_URL: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().url('OPENWA_BASE_URL must be a valid URL').optional(),
    ),
    OPENWA_API_KEY: z.string().optional(),
    OPENWA_SESSION_ID: z.string().trim().min(1).default('default'),

    PHONE_OTP_ENABLED: z
      .preprocess((val) => val === 'true' || val === true, z.boolean())
      .default(false),
    OTP_EXPIRY_SECONDS: z.coerce.number().int().positive().default(300),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),

    GOOGLE_WALLET_ISSUER_ID: z.string().optional(),
    GOOGLE_WALLET_SA_EMAIL: z.string().optional(),
    GOOGLE_WALLET_PRIVATE_KEY: z.string().optional(),
    GOOGLE_WALLET_CLASS_PREFIX: z.string().default('tany'),
    GOOGLE_WALLET_CALLBACK_SECRET: z.string().min(16).optional(),

    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),

    EMAIL_PROVIDER: z.enum(['resend', 'brevo', 'console']).default('resend'),
    BREVO_API_KEY: z.string().optional(),
    BREVO_SMTP_HOST: z.string().default('smtp-relay.brevo.com'),
    BREVO_SMTP_PORT: z.coerce.number().int().default(587),
    BREVO_SMTP_USER: z.string().optional(),
    BREVO_SMTP_KEY: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default('Tany <noreply@itqan.isroot.in>'),

    SENTRY_DSN: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z
        .string()
        .url('SENTRY_DSN must be a valid http/https Sentry ingest URL')
        .refine(
          (val) => val.startsWith('https://') || val.startsWith('http://'),
          'SENTRY_DSN must use http:// or https://',
        )
        .optional(),
    ),
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),

    PRIVACY_POLICY_VERSION: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._-]{1,40}$/, 'PRIVACY_POLICY_VERSION must match ^[a-zA-Z0-9._-]{1,40}$')
      .default('2026-11-v1'),
    CONSENT_TEXT_VERSION: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._-]{1,40}$/, 'CONSENT_TEXT_VERSION must match ^[a-zA-Z0-9._-]{1,40}$')
      .default('2026-11-v1'),

    RETENTION_INACTIVE_CUSTOMER_DAYS: z.coerce.number().int().min(30).max(36500).default(730),
    RETENTION_AUDIT_LOG_DAYS: z.coerce.number().int().min(30).max(36500).default(365),
    RETENTION_MESSAGE_LOG_DAYS: z.coerce.number().int().min(7).max(36500).default(180),
    RETENTION_JOB_INTERVAL_MS: z.coerce.number().int().min(0).max(2147483647).default(86400000),
    RETENTION_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),

    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),
    ENABLE_API_DOCS: z
      .preprocess(
        (val) => (val === undefined || val === '' ? undefined : val === 'true' || val === true),
        z.boolean().optional(),
      )
      .optional(),

    JOB_RUNNER_BACKEND: z.enum(['memory', 'postgres', 'qstash']).default('memory'),
    JOB_RUNNER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(3600000).default(5000),
    QSTASH_URL: z.string().url().optional(),
    QSTASH_TOKEN: z.string().optional(),
    QSTASH_CURRENT_SIGNING_KEY: z.string().optional(),
    QSTASH_NEXT_SIGNING_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.JOB_RUNNER_BACKEND === 'qstash') {
      const qstashRequired = [
        'QSTASH_TOKEN',
        'QSTASH_CURRENT_SIGNING_KEY',
        'QSTASH_NEXT_SIGNING_KEY',
      ] as const;
      for (const field of qstashRequired) {
        if (!env[field] || env[field].trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} is required when JOB_RUNNER_BACKEND=qstash`,
          });
        }
      }
    }

    if (env.NODE_ENV !== 'production') {
      return;
    }

    if (env.JOB_RUNNER_BACKEND === 'memory') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JOB_RUNNER_BACKEND'],
        message:
          'JOB_RUNNER_BACKEND=memory is not permitted in production (must be postgres or qstash)',
      });
    }

    if (!hasValidPostgresSsl(env.DATABASE_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message:
          'DATABASE_URL must be a valid postgres/postgresql URL with sslmode=require (or verify-full/verify-ca) in production',
      });
    }

    if (env.DATABASE_URL_UNPOOLED && !hasValidPostgresSsl(env.DATABASE_URL_UNPOOLED)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL_UNPOOLED'],
        message:
          'DATABASE_URL_UNPOOLED must include sslmode=require (or verify-full/verify-ca) in production',
      });
    }

    if (!isTlsRedisUrl(env.REDIS_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL must use TLS (rediss://) in production',
      });
    }

    if (
      env.MESSAGING_PROVIDER === 'baileys' ||
      env.MESSAGING_PROVIDER === 'waha' ||
      env.MESSAGING_PROVIDER === 'openwa'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MESSAGING_PROVIDER'],
        message: `MESSAGING_PROVIDER="${env.MESSAGING_PROVIDER}" is strictly prohibited in production`,
      });
    }

    if (env.MESSAGING_PROVIDER === 'console') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MESSAGING_PROVIDER'],
        message:
          'MESSAGING_PROVIDER="console" is not permitted in production (must be cloudapi or manual)',
      });
    }

    const effectiveOtpProvider = env.OTP_MESSAGING_PROVIDER ?? env.MESSAGING_PROVIDER;

    if (env.PHONE_OTP_ENABLED && effectiveOtpProvider !== 'cloudapi') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [env.OTP_MESSAGING_PROVIDER ? 'OTP_MESSAGING_PROVIDER' : 'MESSAGING_PROVIDER'],
        message: `OTP delivery requires an automated production provider (cloudapi); "${effectiveOtpProvider}" cannot deliver OTPs in production. Set OTP_MESSAGING_PROVIDER=cloudapi (or MESSAGING_PROVIDER=cloudapi).`,
      });
    }

    if (effectiveOtpProvider === 'cloudapi') {
      if (!env.WHATSAPP_CLOUD_API_TOKEN || env.WHATSAPP_CLOUD_API_TOKEN.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_CLOUD_API_TOKEN'],
          message:
            'WHATSAPP_CLOUD_API_TOKEN is required when cloudapi is configured for messaging or OTP delivery in production',
        });
      }
      if (!env.WHATSAPP_PHONE_NUMBER_ID || env.WHATSAPP_PHONE_NUMBER_ID.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_PHONE_NUMBER_ID'],
          message:
            'WHATSAPP_PHONE_NUMBER_ID is required when cloudapi is configured for messaging or OTP delivery in production',
        });
      }
    }

    if (env.MESSAGING_PROVIDER === 'cloudapi') {
      if (!env.WHATSAPP_APP_SECRET || env.WHATSAPP_APP_SECRET.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_APP_SECRET'],
          message: 'WHATSAPP_APP_SECRET is required when MESSAGING_PROVIDER=cloudapi in production',
        });
      }
      if (!env.WHATSAPP_VERIFY_TOKEN || env.WHATSAPP_VERIFY_TOKEN.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_VERIFY_TOKEN'],
          message:
            'WHATSAPP_VERIFY_TOKEN is required when MESSAGING_PROVIDER=cloudapi in production',
        });
      }
    }

    if (!env.PHONE_OTP_ENABLED) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PHONE_OTP_ENABLED'],
        message: 'PHONE_OTP_ENABLED must be true in production to protect existing customer cards',
      });
    }

    if (env.EMAIL_PROVIDER === 'console') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EMAIL_PROVIDER'],
        message:
          'EMAIL_PROVIDER="console" is not permitted in production (must be resend or brevo)',
      });
    }

    if (env.EMAIL_PROVIDER === 'resend') {
      if (!env.RESEND_API_KEY || env.RESEND_API_KEY.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RESEND_API_KEY'],
          message: 'RESEND_API_KEY is required when EMAIL_PROVIDER=resend in production',
        });
      }
    }

    if (env.EMAIL_PROVIDER === 'brevo') {
      const brevoKey = env.BREVO_API_KEY ?? env.BREVO_SMTP_KEY;
      if (!brevoKey || brevoKey.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['BREVO_API_KEY'],
          message:
            'BREVO_API_KEY or BREVO_SMTP_KEY is required when EMAIL_PROVIDER=brevo in production',
        });
      }
    }

    const secretFields = [
      'BETTER_AUTH_SECRET',
      'CARD_TOKEN_SECRET',
      'SUPERADMIN_PASSWORD',
    ] as const;
    for (const field of secretFields) {
      if (isPlaceholderSecret(env[field])) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: `${field} must not use a development placeholder in production`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: Record<string, unknown> = process.env): Env {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const errorMessages = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Environment variable validation failed:\n${errorMessages}`);
  }

  return result.data;
}

// Global cached config instance (evaluated lazily when imported)
let cachedConfig: Env | null = null;

/** Clears the cached config — use in tests that mutate process.env before import. */
export function resetConfig(): void {
  cachedConfig = null;
}

export function getConfig(): Env {
  if (!cachedConfig) {
    cachedConfig = parseEnv(process.env);
  }
  return cachedConfig;
}

export const config = new Proxy({} as Env, {
  get(_target, prop: string) {
    return getConfig()[prop as keyof Env];
  },
});
