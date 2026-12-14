import { describe, it, expect, beforeEach, vi } from 'vitest';
import crypto from 'node:crypto';
import type { GoogleAuth } from 'google-auth-library';
import { GoogleWalletClient } from '@/modules/wallet/clients/google-wallet.client.js';
import type { WalletConfig } from '@/modules/wallet/config.js';
import type { WalletClassPayload, WalletObjectPayload } from '@/modules/wallet/types.js';
import { AppError } from '@/platform/errors.js';

describe('GoogleWalletClient', () => {
  // Generate a test RSA 2048 keypair
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const testConfig: WalletConfig = {
    issuerId: '33880000000222',
    serviceAccountEmail: 'test-wallet@sa.iam.gserviceaccount.com',
    privateKey,
    classPrefix: 'tany',
  };

  const sampleClass: WalletClassPayload = {
    id: '33880000000222.tany_prog1',
    issuerName: 'Coffee Shop',
    programName: 'Loyalty Club',
    hexBackgroundColor: '#123456',
    logoUrl: 'https://example.com/logo.png',
  };

  const sampleObject: WalletObjectPayload = {
    id: '33880000000222.tany_card1',
    classId: '33880000000222.tany_prog1',
    state: 'ACTIVE',
    barcodeValue: 'card_tok_123',
    barcodeAltText: 'CARD-123',
    customerName: 'Karim',
    loyaltyPoints: {
      balance: 3,
      label: 'Stamps',
    },
    secondaryLoyaltyPoints: {
      balance: 0,
      label: 'Rewards',
    },
  };

  // Mock GoogleAuth
  const mockAuth = {
    getClient: vi.fn().mockResolvedValue({
      getAccessToken: vi.fn().mockResolvedValue({ token: 'mock-access-token' }),
    }),
  } as unknown as GoogleAuth;

  let client: GoogleWalletClient;

  beforeEach(() => {
    vi.restoreAllMocks();
    client = new GoogleWalletClient(testConfig, mockAuth);
  });

  describe('Payload Mappers', () => {
    it('maps WalletClassPayload to Google LoyaltyClass schema', () => {
      const googleClass = client.mapClassToGoogle(sampleClass);

      expect(googleClass.id).toBe(sampleClass.id);
      expect(googleClass.issuerName).toBe(sampleClass.issuerName);
      expect(googleClass.programName).toBe(sampleClass.programName);
      expect(googleClass.hexBackgroundColor).toBe(sampleClass.hexBackgroundColor);
      expect(googleClass.programLogo).toEqual({
        sourceUri: { uri: sampleClass.logoUrl },
        contentDescription: {
          defaultValue: { language: 'en', value: sampleClass.programName },
        },
      });
    });

    it('maps WalletObjectPayload to Google LoyaltyObject schema', () => {
      const googleObject = client.mapObjectToGoogle(sampleObject);

      expect(googleObject.id).toBe(sampleObject.id);
      expect(googleObject.classId).toBe(sampleObject.classId);
      expect(googleObject.state).toBe(sampleObject.state);
      expect(googleObject.barcode).toEqual({
        type: 'QR_CODE',
        value: sampleObject.barcodeValue,
        alternateText: sampleObject.barcodeAltText,
      });
      expect(googleObject.loyaltyPoints).toEqual({
        balance: { string: '3' },
        label: 'Stamps',
      });
      expect(googleObject.secondaryLoyaltyPoints).toEqual({
        balance: { string: '0' },
        label: 'Rewards',
      });
    });
  });

  describe('Save Link & RS256 JWT Generation', () => {
    it('generates a valid signed RS256 JWT Save-to-Google-Wallet link', async () => {
      const link = await client.generateSaveLink({
        loyaltyClasses: [sampleClass],
        loyaltyObjects: [sampleObject],
      });

      expect(link.startsWith('https://pay.google.com/gp/v/save/')).toBe(true);

      const jwt = link.replace('https://pay.google.com/gp/v/save/', '');
      const [headerB64, payloadB64, signatureB64] = jwt.split('.');

      expect(headerB64).toBeDefined();
      expect(payloadB64).toBeDefined();
      expect(signatureB64).toBeDefined();

      const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8'));
      expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });

      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
      expect(payload.iss).toBe(testConfig.serviceAccountEmail);
      expect(payload.aud).toBe('google');
      expect(payload.typ).toBe('savetowallet');
      expect(payload.payload.loyaltyClasses).toHaveLength(1);
      expect(payload.payload.loyaltyObjects).toHaveLength(1);

      // Verify the cryptographic signature using the public key
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerB64}.${payloadB64}`);
      const isValid = verifier.verify(publicKey, signatureB64, 'base64url');
      expect(isValid).toBe(true);
    });
  });

  describe('API Calls & Error Handling', () => {
    it('handles 404 by returning null in getClass', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        text: vi.fn().mockResolvedValue('Not Found'),
      });

      const result = await client.getClass('nonexistent');
      expect(result).toBeNull();
    });

    it('throws AppError with 502 when Google API is down', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: vi.fn().mockResolvedValue('Internal Google Error'),
      });

      await expect(client.getClass('any-id')).rejects.toThrow(AppError);
    });

    it('creates class with POST and updates with PUT on 400 conflict', async () => {
      let callCount = 0;
      global.fetch = vi.fn().mockImplementation((url, options) => {
        callCount++;
        if (options.method === 'POST') {
          // Simulate already exists error
          return Promise.resolve({
            ok: false,
            status: 400,
            text: () =>
              Promise.resolve(JSON.stringify({ error: { message: 'Class already exists' } })),
          });
        }
        if (options.method === 'PUT') {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ id: sampleClass.id }),
          });
        }
        return Promise.reject(new Error('Unexpected call'));
      });

      const res = await client.createOrUpdateClass(sampleClass);
      expect(res).toEqual(sampleClass);
      expect(callCount).toBe(2);
    });

    it('passes AbortSignal timeout to fetch and maps TimeoutError to 502 GOOGLE_WALLET_UNAVAILABLE (SEC-06)', async () => {
      let receivedSignal: AbortSignal | undefined;
      global.fetch = vi.fn().mockImplementation((_url, options: RequestInit) => {
        receivedSignal = options.signal ?? undefined;
        return Promise.reject(
          new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        );
      });

      const timedClient = new GoogleWalletClient(testConfig, mockAuth, { timeoutMs: 250 });

      await expect(timedClient.getClass('any-id')).rejects.toMatchObject({
        statusCode: 502,
        code: 'GOOGLE_WALLET_UNAVAILABLE',
      });
      expect(receivedSignal).toBeInstanceOf(AbortSignal);
    });

    it('propagates and combines caller AbortSignal into addMessage fetch requests (SEC-06)', async () => {
      const controller = new AbortController();
      let receivedSignal: AbortSignal | undefined;

      global.fetch = vi.fn().mockImplementation((_url, options: RequestInit) => {
        receivedSignal = options.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          options.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Caller aborted', 'AbortError')),
            { once: true },
          );
        });
      });

      const callPromise = client.addMessage(
        sampleObject.id,
        { header: 'Promo', body: 'Free coffee', messageType: 'TEXT_AND_NOTIFY' },
        { signal: controller.signal },
      );

      // Yield briefly until fetch has been invoked, then abort the caller signal
      await new Promise((resolve) => setTimeout(resolve, 10));
      controller.abort();

      await expect(callPromise).rejects.toMatchObject({
        statusCode: 502,
        code: 'GOOGLE_WALLET_UNAVAILABLE',
      });
      expect(receivedSignal?.aborted).toBe(true);
    });
  });
});
