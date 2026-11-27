import { z } from 'zod';
import { config as globalConfig } from '@/config/env.js';
import { AppError } from '@/platform/errors.js';

export interface WalletConfig {
  issuerId: string;
  serviceAccountEmail: string;
  privateKey: string;
  classPrefix: string;
}

export function normalizePrivateKey(rawKey: string): string {
  let key = rawKey.trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n').trim();
}

export const walletConfigSchema = z.object({
  issuerId: z.string().min(1, 'GOOGLE_WALLET_ISSUER_ID cannot be empty'),
  serviceAccountEmail: z.string().email('GOOGLE_WALLET_SA_EMAIL must be a valid email'),
  privateKey: z
    .string()
    .min(1, 'GOOGLE_WALLET_PRIVATE_KEY cannot be empty')
    .refine(
      (key) => {
        const normalized = normalizePrivateKey(key);
        return (
          normalized.includes('-----BEGIN PRIVATE KEY-----') &&
          normalized.includes('-----END PRIVATE KEY-----')
        );
      },
      {
        message:
          'GOOGLE_WALLET_PRIVATE_KEY must contain valid PEM markers (-----BEGIN PRIVATE KEY----- ... -----END PRIVATE KEY-----)',
      },
    ),
  classPrefix: z
    .string()
    .min(1)
    .regex(
      /^[a-zA-Z0-9_-]+$/,
      'GOOGLE_WALLET_CLASS_PREFIX must contain only alphanumeric, underscores, or dashes',
    )
    .default('tany'),
});

export function isWalletConfigured(env: Partial<Record<string, unknown>> = globalConfig): boolean {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID !== undefined ? process.env.GOOGLE_WALLET_ISSUER_ID : env.GOOGLE_WALLET_ISSUER_ID;
  const saEmail = process.env.GOOGLE_WALLET_SA_EMAIL !== undefined ? process.env.GOOGLE_WALLET_SA_EMAIL : env.GOOGLE_WALLET_SA_EMAIL;
  const privateKey = process.env.GOOGLE_WALLET_PRIVATE_KEY !== undefined ? process.env.GOOGLE_WALLET_PRIVATE_KEY : env.GOOGLE_WALLET_PRIVATE_KEY;

  return (
    typeof issuerId === 'string' &&
    issuerId.trim().length > 0 &&
    typeof saEmail === 'string' &&
    saEmail.trim().length > 0 &&
    typeof privateKey === 'string' &&
    privateKey.trim().length > 0
  );
}

export function parseWalletConfig(
  env: Partial<Record<string, unknown>> = globalConfig,
): WalletConfig {
  const rawIssuerId = process.env.GOOGLE_WALLET_ISSUER_ID !== undefined ? process.env.GOOGLE_WALLET_ISSUER_ID : env.GOOGLE_WALLET_ISSUER_ID;
  const rawSaEmail = process.env.GOOGLE_WALLET_SA_EMAIL !== undefined ? process.env.GOOGLE_WALLET_SA_EMAIL : env.GOOGLE_WALLET_SA_EMAIL;
  const rawPrivateKey = process.env.GOOGLE_WALLET_PRIVATE_KEY !== undefined ? process.env.GOOGLE_WALLET_PRIVATE_KEY : env.GOOGLE_WALLET_PRIVATE_KEY;
  const rawClassPrefix = process.env.GOOGLE_WALLET_CLASS_PREFIX !== undefined ? process.env.GOOGLE_WALLET_CLASS_PREFIX : (env.GOOGLE_WALLET_CLASS_PREFIX || 'tany');

  const result = walletConfigSchema.safeParse({
    issuerId: typeof rawIssuerId === 'string' ? rawIssuerId.trim() : '',
    serviceAccountEmail: typeof rawSaEmail === 'string' ? rawSaEmail.trim() : '',
    privateKey: typeof rawPrivateKey === 'string' ? rawPrivateKey : '',
    classPrefix: typeof rawClassPrefix === 'string' ? rawClassPrefix.trim() : 'tany',
  });

  if (!result.success) {
    const errorDetails = result.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join(', ');
    throw new AppError(
      500,
      'WALLET_CONFIG_ERROR',
      `Google Wallet configuration error: ${errorDetails}`,
    );
  }

  return {
    issuerId: result.data.issuerId,
    serviceAccountEmail: result.data.serviceAccountEmail,
    privateKey: normalizePrivateKey(result.data.privateKey),
    classPrefix: result.data.classPrefix,
  };
}
