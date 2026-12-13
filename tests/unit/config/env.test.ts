import { describe, it, expect } from 'vitest';
import { parseEnv } from '@/config/env.js';

describe('Config / env validation', () => {
  const validBaseEnv = {
    DATABASE_URL: 'postgres://app:app@localhost:5432/tany',
    REDIS_URL: 'redis://localhost:6379',
    BETTER_AUTH_SECRET: 'super_secret_auth_token_at_least_16_chars',
    CARD_TOKEN_SECRET: 'card_token_secret_at_least_16_chars_long',
  };

  it('successfully parses valid environment variables', () => {
    const env = parseEnv(validBaseEnv);

    expect(env.DATABASE_URL).toBe(validBaseEnv.DATABASE_URL);
    expect(env.REDIS_URL).toBe(validBaseEnv.REDIS_URL);
    expect(env.BETTER_AUTH_SECRET).toBe(validBaseEnv.BETTER_AUTH_SECRET);
    expect(env.CARD_TOKEN_SECRET).toBe(validBaseEnv.CARD_TOKEN_SECRET);
  });

  it('applies default values for optional variables', () => {
    const env = parseEnv(validBaseEnv);

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.API_BASE_URL).toBe('http://localhost:4000');
    expect(env.APP_BASE_URL).toBe('http://localhost:3000');
    expect(env.RATE_LIMIT_WINDOW_MS).toBe(60000);
    expect(env.RATE_LIMIT_MAX).toBe(100);
    expect(env.RATE_LIMIT_AUTH_MAX).toBe(10);
    expect(env.STAMP_COOLDOWN_SECONDS).toBe(60);
    expect(env.MESSAGING_PROVIDER).toBe('console');
    expect(env.EMAIL_PROVIDER).toBe('resend');
    expect(env.BREVO_SMTP_HOST).toBe('smtp-relay.brevo.com');
    expect(env.BREVO_SMTP_PORT).toBe(587);
    expect(env.SUPERADMIN_EMAIL).toBe('admin@tany.local');
    expect(env.PHONE_OTP_ENABLED).toBe(false);
    expect(env.OTP_EXPIRY_SECONDS).toBe(300);
    expect(env.OTP_MAX_ATTEMPTS).toBe(3);
    expect(env.OTP_RESEND_COOLDOWN_SECONDS).toBe(60);
    expect(env.PRIVACY_POLICY_VERSION).toBe('2026-11-v1');
    expect(env.CONSENT_TEXT_VERSION).toBe('2026-11-v1');
    expect(env.RETENTION_INACTIVE_CUSTOMER_DAYS).toBe(730);
    expect(env.RETENTION_AUDIT_LOG_DAYS).toBe(365);
    expect(env.RETENTION_MESSAGE_LOG_DAYS).toBe(180);
    expect(env.RETENTION_JOB_INTERVAL_MS).toBe(86400000);
    expect(env.RETENTION_BATCH_SIZE).toBe(100);
    expect(env.TRUST_PROXY).toBe(1);
    expect(env.ENABLE_API_DOCS).toBeUndefined();
    expect(env.GOOGLE_WALLET_CALLBACK_SECRET).toBeUndefined();
    expect(env.ANOMALY_RAPID_STAMP_MAX).toBe(5);
    expect(env.ANOMALY_RAPID_STAMP_WINDOW_SECONDS).toBe(60);
    expect(env.LOCKOUT_MAX_ATTEMPTS).toBe(5);
    expect(env.LOCKOUT_WINDOW_SECONDS).toBe(900);
  });

  it('correctly parses PHONE_OTP_ENABLED boolean flag', () => {
    const envTrue = parseEnv({
      ...validBaseEnv,
      PHONE_OTP_ENABLED: 'true',
    });
    expect(envTrue.PHONE_OTP_ENABLED).toBe(true);

    const envFalse = parseEnv({
      ...validBaseEnv,
      PHONE_OTP_ENABLED: 'false',
    });
    expect(envFalse.PHONE_OTP_ENABLED).toBe(false);
  });

  it('coerces string port to number', () => {
    const env = parseEnv({
      ...validBaseEnv,
      PORT: '8080',
    });

    expect(env.PORT).toBe(8080);
  });

  it('throws descriptive error when required variables are missing', () => {
    expect(() => parseEnv({})).toThrowError(/DATABASE_URL is required/);
    expect(() => parseEnv({})).toThrowError(/REDIS_URL is required/);
    expect(() => parseEnv({})).toThrowError(/BETTER_AUTH_SECRET is required/);
  });

  it('throws when secrets are below minimum length', () => {
    expect(() =>
      parseEnv({
        ...validBaseEnv,
        BETTER_AUTH_SECRET: 'too_short',
      }),
    ).toThrowError(/BETTER_AUTH_SECRET must be at least 16 characters/);
  });

  it('throws when NODE_ENV is invalid', () => {
    expect(() =>
      parseEnv({
        ...validBaseEnv,
        NODE_ENV: 'invalid_env',
      }),
    ).toThrowError(/NODE_ENV/);
  });

  it('throws when PRIVACY_POLICY_VERSION or CONSENT_TEXT_VERSION has invalid characters', () => {
    expect(() =>
      parseEnv({
        ...validBaseEnv,
        PRIVACY_POLICY_VERSION: 'invalid version!',
      }),
    ).toThrowError(/PRIVACY_POLICY_VERSION/);

    expect(() =>
      parseEnv({
        ...validBaseEnv,
        CONSENT_TEXT_VERSION: 'invalid version!',
      }),
    ).toThrowError(/CONSENT_TEXT_VERSION/);
  });

  it('throws when retention configuration values are out of allowed bounds', () => {
    expect(() =>
      parseEnv({
        ...validBaseEnv,
        RETENTION_INACTIVE_CUSTOMER_DAYS: '10',
      }),
    ).toThrowError(/RETENTION_INACTIVE_CUSTOMER_DAYS/);

    expect(() =>
      parseEnv({
        ...validBaseEnv,
        RETENTION_BATCH_SIZE: '5000',
      }),
    ).toThrowError(/RETENTION_BATCH_SIZE/);
  });

  it('validates GOOGLE_WALLET_CALLBACK_SECRET length if provided', () => {
    const valid = parseEnv({
      ...validBaseEnv,
      GOOGLE_WALLET_CALLBACK_SECRET: 'at-least-16-chars-long-secret',
    });
    expect(valid.GOOGLE_WALLET_CALLBACK_SECRET).toBe('at-least-16-chars-long-secret');

    expect(() =>
      parseEnv({
        ...validBaseEnv,
        GOOGLE_WALLET_CALLBACK_SECRET: 'too-short',
      }),
    ).toThrow();
  });

  describe('Production environment validation (Step 10.1)', () => {
    const validProdEnv = {
      NODE_ENV: 'production',
      API_BASE_URL: 'https://api.tany.eg',
      APP_BASE_URL: 'https://app.tany.eg',
      CORS_ORIGINS: 'https://app.tany.eg',
      DATABASE_URL:
        'postgresql://neondb_owner:secret@ep-shy-river-pooler.c-8.us-east-2.aws.neon.tech/neondb?channel_binding=require&sslmode=require',
      DATABASE_URL_UNPOOLED:
        'postgresql://neondb_owner:secret@ep-shy-river.c-8.us-east-2.aws.neon.tech/neondb?channel_binding=require&sslmode=require',
      REDIS_URL: 'rediss://default:upstash_token@just-coral-220106.upstash.io:6379',
      BETTER_AUTH_SECRET: 'prod_better_auth_secret_64_chars_minimum_entropy_verified_001',
      BETTER_AUTH_URL: 'https://api.tany.eg',
      CARD_TOKEN_SECRET: 'prod_card_token_secret_64_chars_minimum_entropy_verified_002',
      SUPERADMIN_EMAIL: 'ops@tany.eg',
      SUPERADMIN_PASSWORD: 'ProdStrongAdminPassword!9876',
      MESSAGING_PROVIDER: 'cloudapi',
      WHATSAPP_CLOUD_API_TOKEN: 'prod_whatsapp_cloud_api_token_123',
      WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
      WHATSAPP_APP_SECRET: 'prod_whatsapp_app_secret_123',
      WHATSAPP_VERIFY_TOKEN: 'prod_whatsapp_verify_token_123',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_prod_secret_key_12345',
      JOB_RUNNER_BACKEND: 'postgres',
      PHONE_OTP_ENABLED: 'true',
    };

    it('accepts valid Neon SSL and Upstash rediss:// URLs in production', () => {
      const env = parseEnv(validProdEnv);
      expect(env.NODE_ENV).toBe('production');
      expect(env.DATABASE_URL).toContain('sslmode=require');
      expect(env.REDIS_URL).toMatch(/^rediss:\/\//);
    });

    it('rejects DATABASE_URL missing sslmode or using sslmode=disable in production', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          DATABASE_URL: 'postgresql://user:pass@ep-host.neon.tech/neondb',
        }),
      ).toThrowError(/DATABASE_URL must be a valid postgres\/postgresql URL with sslmode=require/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          DATABASE_URL: 'postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=disable',
        }),
      ).toThrowError(/DATABASE_URL must be a valid postgres\/postgresql URL with sslmode=require/);
    });

    it('rejects non-TLS redis:// URL in production', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          REDIS_URL: 'redis://just-coral-220106.upstash.io:6379',
        }),
      ).toThrowError(/REDIS_URL must use TLS \(rediss:\/\/\) in production/);
    });

    it('rejects console messaging provider in production (TNY-022)', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'console',
        }),
      ).toThrowError(/MESSAGING_PROVIDER="console" is not permitted in production/i);
    });

    it('rejects cloudapi messaging provider when credentials are missing in production (TNY-022)', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'cloudapi',
          WHATSAPP_CLOUD_API_TOKEN: '',
        }),
      ).toThrowError(/WHATSAPP_CLOUD_API_TOKEN is required/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'cloudapi',
          WHATSAPP_PHONE_NUMBER_ID: '',
        }),
      ).toThrowError(/WHATSAPP_PHONE_NUMBER_ID is required/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'cloudapi',
          WHATSAPP_APP_SECRET: '',
        }),
      ).toThrowError(/WHATSAPP_APP_SECRET is required/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'cloudapi',
          WHATSAPP_VERIFY_TOKEN: '',
        }),
      ).toThrowError(/WHATSAPP_VERIFY_TOKEN is required/);
    });

    it('validates email provider and required credentials in production (TNY-037)', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          EMAIL_PROVIDER: 'console',
        }),
      ).toThrowError(/EMAIL_PROVIDER="console" is not permitted in production/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: '',
        }),
      ).toThrowError(/RESEND_API_KEY is required when EMAIL_PROVIDER=resend in production/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          EMAIL_PROVIDER: 'brevo',
          BREVO_API_KEY: '',
          BREVO_SMTP_KEY: '',
        }),
      ).toThrowError(
        /BREVO_API_KEY or BREVO_SMTP_KEY is required when EMAIL_PROVIDER=brevo in production/,
      );

      const brevoValid = parseEnv({
        ...validProdEnv,
        EMAIL_PROVIDER: 'brevo',
        BREVO_API_KEY: 'xsmtpsib_prod_key',
      });
      expect(brevoValid.EMAIL_PROVIDER).toBe('brevo');
    });

    it('rejects baileys messaging provider and placeholder secrets in production', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'baileys',
        }),
      ).toThrowError(/baileys.*prohibited in production/i);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          BETTER_AUTH_SECRET: 'tany_development_secret_better_auth_1234567890_abcdef',
        }),
      ).toThrowError(/BETTER_AUTH_SECRET must not use a development placeholder/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          CARD_TOKEN_SECRET: 'replace_with_64_char_hex_secret',
        }),
      ).toThrowError(/CARD_TOKEN_SECRET must not use a development placeholder/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          SUPERADMIN_PASSWORD: 'change_me_superadmin_password_123!',
        }),
      ).toThrowError(/SUPERADMIN_PASSWORD must not use a development placeholder/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          DATABASE_URL_UNPOOLED: 'postgresql://user:pass@ep-host.neon.tech/neondb',
        }),
      ).toThrowError(/DATABASE_URL_UNPOOLED must include sslmode=require/);
    });

    it('rejects memory job runner backend in production (TNY-009)', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          JOB_RUNNER_BACKEND: 'memory',
        }),
      ).toThrowError(/JOB_RUNNER_BACKEND=memory is not permitted in production/);
    });

    it('rejects PHONE_OTP_ENABLED=false in production (SEC-02)', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          PHONE_OTP_ENABLED: 'false',
        }),
      ).toThrowError(/PHONE_OTP_ENABLED must be true in production/);
    });

    it('validates QStash signing keys and token when JOB_RUNNER_BACKEND=qstash', () => {
      expect(() =>
        parseEnv({
          ...validProdEnv,
          JOB_RUNNER_BACKEND: 'qstash',
        }),
      ).toThrowError(/QSTASH_TOKEN is required when JOB_RUNNER_BACKEND=qstash/);

      const qstashValid = parseEnv({
        ...validProdEnv,
        JOB_RUNNER_BACKEND: 'qstash',
        QSTASH_URL: 'https://qstash-eu-central-1.upstash.io',
        QSTASH_TOKEN: 'qstash_token_value',
        QSTASH_CURRENT_SIGNING_KEY: 'sig_cur',
        QSTASH_NEXT_SIGNING_KEY: 'sig_next',
      });
      expect(qstashValid.JOB_RUNNER_BACKEND).toBe('qstash');
    });

    it('validates SENTRY_DSN URL format when provided and treats empty string as undefined', () => {
      const emptyDsn = parseEnv({
        ...validBaseEnv,
        SENTRY_DSN: '   ',
      });
      expect(emptyDsn.SENTRY_DSN).toBeUndefined();
      expect(emptyDsn.SENTRY_TRACES_SAMPLE_RATE).toBe(0);

      const validDsn = parseEnv({
        ...validBaseEnv,
        SENTRY_DSN: 'https://publicKey@o123.ingest.sentry.io/456',
      });
      expect(validDsn.SENTRY_DSN).toBe('https://publicKey@o123.ingest.sentry.io/456');

      expect(() =>
        parseEnv({
          ...validBaseEnv,
          SENTRY_DSN: 'sntrys_not_a_dsn_url',
        }),
      ).toThrowError(/SENTRY_DSN must be a valid http\/https Sentry ingest URL/);
    });

    it('supports MESSAGING_PROVIDER=openwa in development and rejects it in production', () => {
      const devEmpty = parseEnv({
        ...validBaseEnv,
        MESSAGING_PROVIDER: 'openwa',
        OPENWA_BASE_URL: '  ',
      });
      expect(devEmpty.MESSAGING_PROVIDER).toBe('openwa');
      expect(devEmpty.OPENWA_BASE_URL).toBeUndefined();
      expect(devEmpty.OPENWA_SESSION_ID).toBe('default');

      const devConfigured = parseEnv({
        ...validBaseEnv,
        MESSAGING_PROVIDER: 'openwa',
        OPENWA_BASE_URL: 'http://localhost:2785',
        OPENWA_API_KEY: 'openwa_key',
        OPENWA_SESSION_ID: 'tany-dev',
      });
      expect(devConfigured.OPENWA_BASE_URL).toBe('http://localhost:2785');
      expect(devConfigured.OPENWA_SESSION_ID).toBe('tany-dev');

      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'openwa',
        }),
      ).toThrowError(/MESSAGING_PROVIDER="openwa" is strictly prohibited in production/);
    });

    it('rejects non-automated OTP delivery providers and missing Cloud API OTP credentials in production (OTP-01)', () => {
      // manual campaign provider without OTP_MESSAGING_PROVIDER=cloudapi cannot deliver OTPs
      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'manual',
        }),
      ).toThrowError(/OTP delivery requires an automated production provider \(cloudapi\)/);

      // Explicit OTP_MESSAGING_PROVIDER=manual is also rejected in production
      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'manual',
          OTP_MESSAGING_PROVIDER: 'manual',
        }),
      ).toThrowError(/OTP delivery requires an automated production provider \(cloudapi\)/);

      // Valid combination: manual campaigns + cloudapi automated OTP delivery
      const validDecoupled = parseEnv({
        ...validProdEnv,
        MESSAGING_PROVIDER: 'manual',
        OTP_MESSAGING_PROVIDER: 'cloudapi',
      });
      expect(validDecoupled.MESSAGING_PROVIDER).toBe('manual');
      expect(validDecoupled.OTP_MESSAGING_PROVIDER).toBe('cloudapi');

      // Missing WhatsApp Cloud API token or phone number ID is rejected even when MESSAGING_PROVIDER=manual
      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'manual',
          OTP_MESSAGING_PROVIDER: 'cloudapi',
          WHATSAPP_CLOUD_API_TOKEN: '',
        }),
      ).toThrowError(/WHATSAPP_CLOUD_API_TOKEN is required/);

      expect(() =>
        parseEnv({
          ...validProdEnv,
          MESSAGING_PROVIDER: 'manual',
          OTP_MESSAGING_PROVIDER: 'cloudapi',
          WHATSAPP_PHONE_NUMBER_ID: '',
        }),
      ).toThrowError(/WHATSAPP_PHONE_NUMBER_ID is required/);
    });
  });
});
