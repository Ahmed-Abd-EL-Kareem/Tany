import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseEnv } from '@/config/env.js';

function parseRenderEnvVars(yamlText: string): Record<string, string> {
  const lines = yamlText.split(/\r?\n/);
  const env: Record<string, string> = {};
  let currentKey: string | null = null;

  for (const line of lines) {
    const keyMatch = line.match(/^\s*-\s+key:\s+([A-Z0-9_]+)\s*$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      continue;
    }

    if (currentKey) {
      const valMatch = line.match(/^\s+value:\s+(.+?)\s*$/);
      if (valMatch) {
        env[currentKey] = valMatch[1].replace(/^['"]|['"]$/g, '');
        currentKey = null;
        continue;
      }
      if (/^\s+sync:\s+false\s*$/.test(line)) {
        env[currentKey] = '';
        currentKey = null;
      }
    }
  }

  return env;
}

describe('Config / Render Blueprint Production Compatibility (DEP-01)', () => {
  it('render.yaml aligns with production validation once sync: false secrets are supplied', () => {
    const renderYaml = fs.readFileSync(path.join(process.cwd(), 'render.yaml'), 'utf-8');
    const blueprintEnv = parseRenderEnvVars(renderYaml);

    expect(blueprintEnv.NODE_ENV).toBe('production');
    expect(blueprintEnv.EMAIL_PROVIDER).toBe('resend');
    expect(blueprintEnv.PHONE_OTP_ENABLED).toBe('true');
    expect(blueprintEnv.OTP_MESSAGING_PROVIDER).toBe('cloudapi');
    expect(blueprintEnv.WHATSAPP_OTP_TEMPLATE_NAME).toBe('tany_otp_auth');
    expect(blueprintEnv.JOB_RUNNER_BACKEND).toBe('postgres');
    expect(Object.prototype.hasOwnProperty.call(blueprintEnv, 'RESEND_API_KEY')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(blueprintEnv, 'WHATSAPP_CLOUD_API_TOKEN')).toBe(
      true,
    );
    expect(Object.prototype.hasOwnProperty.call(blueprintEnv, 'WHATSAPP_PHONE_NUMBER_ID')).toBe(
      true,
    );

    const populatedEnv: Record<string, string> = {
      ...blueprintEnv,
      API_BASE_URL: 'https://tany-api-staging.onrender.com',
      APP_BASE_URL: 'https://tany-staging.vercel.app',
      CORS_ORIGINS: 'https://tany-staging.vercel.app',
      DATABASE_URL: 'postgresql://user:pass@ep-pooler.neon.tech/tany?sslmode=require',
      DATABASE_URL_UNPOOLED: 'postgresql://user:pass@ep-direct.neon.tech/tany?sslmode=require',
      REDIS_URL: 'rediss://default:pass@upstash.io:6379',
      BETTER_AUTH_SECRET: 'prod_better_auth_secret_32_characters_long',
      BETTER_AUTH_URL: 'https://tany-api-staging.onrender.com',
      CARD_TOKEN_SECRET: 'prod_card_token_secret_32_characters_long',
      SUPERADMIN_EMAIL: 'ops@tany.eg',
      SUPERADMIN_PASSWORD: 'StrongProdPassword!2026',
      RESEND_API_KEY: 're_prod_valid_key_123',
      WHATSAPP_CLOUD_API_TOKEN: 'EAAG_test_cloudapi_token_123',
      WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
      QSTASH_URL: 'https://qstash.upstash.io',
      QSTASH_TOKEN: 'qstash_tok_123',
      QSTASH_CURRENT_SIGNING_KEY: 'sig_cur_123',
      QSTASH_NEXT_SIGNING_KEY: 'sig_next_123',
    };

    const parsed = parseEnv(populatedEnv);
    expect(parsed.EMAIL_PROVIDER).toBe('resend');
    expect(parsed.PHONE_OTP_ENABLED).toBe(true);
    expect(parsed.OTP_MESSAGING_PROVIDER).toBe('cloudapi');
  });
});
