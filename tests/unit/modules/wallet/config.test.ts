import { describe, it, expect } from 'vitest';
import {
  normalizePrivateKey,
  isWalletConfigured,
  parseWalletConfig,
} from '@/modules/wallet/config.js';
import { AppError } from '@/platform/errors.js';

describe('Google Wallet Config', () => {
  const sampleKey = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC3
-----END PRIVATE KEY-----`;

  describe('normalizePrivateKey', () => {
    it('normalizes escaped newline characters', () => {
      const escaped = '-----BEGIN PRIVATE KEY-----\\nMIIEvgIB...\\n-----END PRIVATE KEY-----';
      const normalized = normalizePrivateKey(escaped);
      expect(normalized).toBe(
        '-----BEGIN PRIVATE KEY-----\nMIIEvgIB...\n-----END PRIVATE KEY-----',
      );
    });

    it('strips enclosing double and single quotes', () => {
      const quoted = '"-----BEGIN PRIVATE KEY-----\\nline1\\n-----END PRIVATE KEY-----"';
      const normalized = normalizePrivateKey(quoted);
      expect(normalized).toBe('-----BEGIN PRIVATE KEY-----\nline1\n-----END PRIVATE KEY-----');

      const singleQuoted = "'-----BEGIN PRIVATE KEY-----\\nline2\\n-----END PRIVATE KEY-----'";
      const normSingle = normalizePrivateKey(singleQuoted);
      expect(normSingle).toBe('-----BEGIN PRIVATE KEY-----\nline2\n-----END PRIVATE KEY-----');
    });
  });

  describe('isWalletConfigured', () => {
    it('returns false when variables are missing or empty', () => {
      expect(isWalletConfigured({})).toBe(false);
      expect(
        isWalletConfigured({
          GOOGLE_WALLET_ISSUER_ID: '',
          GOOGLE_WALLET_SA_EMAIL: 'sa@test.iam.gserviceaccount.com',
          GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
        }),
      ).toBe(false);
      expect(
        isWalletConfigured({
          GOOGLE_WALLET_ISSUER_ID: '123456',
          GOOGLE_WALLET_SA_EMAIL: '',
          GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
        }),
      ).toBe(false);
      expect(
        isWalletConfigured({
          GOOGLE_WALLET_ISSUER_ID: '123456',
          GOOGLE_WALLET_SA_EMAIL: 'sa@test.iam.gserviceaccount.com',
          GOOGLE_WALLET_PRIVATE_KEY: '   ',
        }),
      ).toBe(false);
    });

    it('returns true when all required variables are present', () => {
      expect(
        isWalletConfigured({
          GOOGLE_WALLET_ISSUER_ID: '123456',
          GOOGLE_WALLET_SA_EMAIL: 'sa@test.iam.gserviceaccount.com',
          GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
        }),
      ).toBe(true);
    });
  });

  describe('parseWalletConfig & walletConfigSchema', () => {
    it('successfully parses valid configuration', () => {
      const config = parseWalletConfig({
        GOOGLE_WALLET_ISSUER_ID: '33880000000222',
        GOOGLE_WALLET_SA_EMAIL: 'wallet-sa@myproject.iam.gserviceaccount.com',
        GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
        GOOGLE_WALLET_CLASS_PREFIX: 'tany_prod',
      });

      expect(config.issuerId).toBe('33880000000222');
      expect(config.serviceAccountEmail).toBe('wallet-sa@myproject.iam.gserviceaccount.com');
      expect(config.privateKey).toContain('-----BEGIN PRIVATE KEY-----');
      expect(config.classPrefix).toBe('tany_prod');
    });

    it('uses default classPrefix when not provided', () => {
      const config = parseWalletConfig({
        GOOGLE_WALLET_ISSUER_ID: '33880000000222',
        GOOGLE_WALLET_SA_EMAIL: 'wallet-sa@myproject.iam.gserviceaccount.com',
        GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
      });

      expect(config.classPrefix).toBe('tany');
    });

    it('throws AppError on missing issuerId', () => {
      expect(() =>
        parseWalletConfig({
          GOOGLE_WALLET_ISSUER_ID: '',
          GOOGLE_WALLET_SA_EMAIL: 'wallet-sa@myproject.iam.gserviceaccount.com',
          GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
        }),
      ).toThrow(AppError);
    });

    it('throws AppError on invalid service account email', () => {
      expect(() =>
        parseWalletConfig({
          GOOGLE_WALLET_ISSUER_ID: '123456',
          GOOGLE_WALLET_SA_EMAIL: 'not-an-email',
          GOOGLE_WALLET_PRIVATE_KEY: sampleKey,
        }),
      ).toThrow(AppError);
    });

    it('throws AppError when private key lacks PEM markers', () => {
      expect(() =>
        parseWalletConfig({
          GOOGLE_WALLET_ISSUER_ID: '123456',
          GOOGLE_WALLET_SA_EMAIL: 'wallet-sa@myproject.iam.gserviceaccount.com',
          GOOGLE_WALLET_PRIVATE_KEY: 'invalid-non-pem-key',
        }),
      ).toThrow(AppError);
    });
  });
});
