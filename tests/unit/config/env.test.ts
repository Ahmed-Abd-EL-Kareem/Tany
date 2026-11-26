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
});
