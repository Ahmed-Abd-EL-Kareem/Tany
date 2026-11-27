import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createApp } from '@/app.js';

vi.mock('@/db/client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db/client.js')>();
  return {
    ...actual,
    checkDbHealth: vi.fn().mockResolvedValue({ status: 'ok', latencyMs: 1 }),
  };
});

vi.mock('@/platform/redis.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/redis.js')>();
  return {
    ...actual,
    checkRedisHealth: vi.fn().mockResolvedValue({ status: 'ok', latencyMs: 1 }),
  };
});
import {
  parseCorsOrigins,
  buildTrustedOrigins,
  escapeHtml,
  assertSafeGoogleWalletRedirect,
  isApiDocsEnabled,
} from '@/platform/security.js';
import { REDACTED_PATHS } from '@/config/logger.js';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  publicJoinBodySchema,
  updateConsentBodySchema,
  requestOtpBodySchema,
  verifyOtpBodySchema,
} from '@/modules/public/index.js';
import {
  createPublicJoinHandler,
  createGetPublicCardHandler,
  createUpdatePublicCardConsentHandler,
  createRequestPublicOtpHandler,
  createVerifyPublicOtpHandler,
  type PublicJoinService,
} from '@/modules/public/index.js';
import {
  createPublicDataRequestHandler,
  publicDataRequestBodySchema,
  type ComplianceService,
} from '@/modules/compliance/index.js';
import {
  createGetGoogleWalletSaveLinkHandler,
  type WalletService,
} from '@/modules/wallet/index.js';
import { createGetPublicBrandHandler, type BrandService } from '@/modules/brand/index.js';

describe('Security Review & Hardening (Step 9.4)', () => {
  describe('Security headers & Swagger production gating', () => {
    it('sets strict security headers, hides x-powered-by, enables HSTS, and disables /docs in production', async () => {
      const prodApp = createApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.tany.eg',
        TRUST_PROXY: 1,
        ENABLE_API_DOCS: undefined,
      });

      const healthRes = await request(prodApp).get('/api/v1/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers['x-powered-by']).toBeUndefined();
      expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
      expect(healthRes.headers['x-frame-options']).toBe('DENY');
      expect(healthRes.headers['referrer-policy']).toBe('no-referrer');
      expect(healthRes.headers['content-security-policy']).toContain("default-src 'none'");
      expect(healthRes.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(healthRes.headers['strict-transport-security']).toContain('max-age=31536000');

      const docsRes = await request(prodApp).get('/docs');
      expect(docsRes.status).toBe(404);
      const specRes = await request(prodApp).get('/openapi.json');
      expect(specRes.status).toBe(404);
    });

    it('allows /openapi.json when ENABLE_API_DOCS=true even in production', async () => {
      const prodDocsApp = createApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.tany.eg',
        TRUST_PROXY: 1,
        ENABLE_API_DOCS: true,
      });

      const specRes = await request(prodDocsApp).get('/openapi.json');
      expect(specRes.status).toBe(200);
      expect(specRes.body.openapi).toBe('3.0.0');
    });

    it('evaluates isApiDocsEnabled defaults safely', () => {
      expect(isApiDocsEnabled({ NODE_ENV: 'production' })).toBe(false);
      expect(isApiDocsEnabled({ NODE_ENV: 'production', ENABLE_API_DOCS: true })).toBe(true);
      expect(isApiDocsEnabled({ NODE_ENV: 'development' })).toBe(true);
      expect(isApiDocsEnabled({ NODE_ENV: 'development', ENABLE_API_DOCS: false })).toBe(false);
    });
  });

  describe('CORS policy & wildcard protection', () => {
    it('allows configured origins with credentials and rejects unknown origins with 403', async () => {
      const prodApp = createApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.tany.eg, https://admin.tany.eg',
        TRUST_PROXY: 1,
        ENABLE_API_DOCS: false,
      });

      const allowedRes = await request(prodApp)
        .get('/api/v1/health')
        .set('Origin', 'https://app.tany.eg');
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('https://app.tany.eg');
      expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

      const rejectedRes = await request(prodApp)
        .get('/api/v1/health')
        .set('Origin', 'https://evil.attacker.com');
      expect(rejectedRes.status).toBe(403);
      expect(rejectedRes.body.error.code).toBe('CORS_ORIGIN_NOT_ALLOWED');
    });

    it('strips wildcard "*" in production so credentials cannot be paired with any origin', async () => {
      expect(parseCorsOrigins('https://app.tany.eg, *', true)).toEqual(['https://app.tany.eg']);
      expect(parseCorsOrigins('https://app.tany.eg, *', false)).toEqual([
        'https://app.tany.eg',
        '*',
      ]);

      const prodWildcardApp = createApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: '*',
        TRUST_PROXY: 1,
        ENABLE_API_DOCS: false,
      });

      const res = await request(prodWildcardApp)
        .get('/api/v1/health')
        .set('Origin', 'https://evil.attacker.com');
      expect(res.status).toBe(403);
    });
  });

  describe('Trusted origins, HTML escaping, redirect guard, and log redaction', () => {
    it('builds trustedOrigins excluding wildcards and invalid URLs', () => {
      expect(
        buildTrustedOrigins({
          betterAuthUrl: 'https://api.tany.eg',
          appBaseUrl: 'https://app.tany.eg',
          corsOrigins: 'https://pos.tany.eg/path, *, not-a-url',
        }),
      ).toEqual(['https://api.tany.eg', 'https://app.tany.eg', 'https://pos.tany.eg']);
    });

    it('escapes HTML special characters in email links and tokens', () => {
      expect(escapeHtml('<script>alert("xss")</script>&\'test\'')).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&#39;test&#39;',
      );
    });

    it('allows only https://pay.google.com/ redirects in Google Wallet redirect handler', () => {
      expect(
        assertSafeGoogleWalletRedirect('https://pay.google.com/gp/v/save/eyJhbGciOiJSUzI1NiJ9'),
      ).toContain('https://pay.google.com/');
      expect(() => assertSafeGoogleWalletRedirect('https://evil.com/phish')).toThrow();
      expect(() => assertSafeGoogleWalletRedirect('javascript:alert(1)')).toThrow();
      expect(() => assertSafeGoogleWalletRedirect('//evil.com')).toThrow();
    });

    it('redacts PII and OTP fields in pino REDACTED_PATHS', () => {
      for (const path of [
        'phone',
        'email',
        'otpCode',
        'verificationToken',
        'apiKey',
        '*.phone',
        '*.email',
        '*.otpCode',
        '*.verificationToken',
      ]) {
        expect(REDACTED_PATHS).toContain(path);
      }
    });
  });

  describe('Public routes input fuzzing', () => {
    function createPublicFuzzApp() {
      const mockPublicService = {
        joinProgram: vi.fn().mockRejectedValue(new Error('Should not reach service on bad input')),
        getPublicCard: vi.fn().mockResolvedValue(null),
        updateCardConsent: vi.fn().mockResolvedValue({}),
        sendJoinOtp: vi.fn().mockResolvedValue({}),
        verifyJoinOtp: vi.fn().mockResolvedValue({}),
      } as unknown as PublicJoinService;

      const mockComplianceService = {
        submitPublicDataRequest: vi.fn().mockResolvedValue({}),
      } as unknown as ComplianceService;

      const mockWalletService = {
        getOrCreateCardSaveLink: vi
          .fn()
          .mockResolvedValue({ saveUrl: 'https://pay.google.com/ok' }),
      } as unknown as WalletService;

      const mockBrandService = {
        getPublicBrandBySlug: vi.fn().mockResolvedValue({}),
      } as unknown as BrandService;

      const fuzzApp = express();
      fuzzApp.use(express.json({ limit: '100kb' }));

      fuzzApp.post(
        '/api/v1/public/join/:programSlug',
        validateBody(publicJoinBodySchema),
        createPublicJoinHandler(mockPublicService),
      );
      fuzzApp.get('/api/v1/public/cards/:publicId', createGetPublicCardHandler(mockPublicService));
      fuzzApp.patch(
        '/api/v1/public/cards/:publicId/consent',
        validateBody(updateConsentBodySchema),
        createUpdatePublicCardConsentHandler(mockPublicService),
      );
      fuzzApp.post(
        '/api/v1/public/cards/:publicId/data-request',
        validateBody(publicDataRequestBodySchema),
        createPublicDataRequestHandler(mockComplianceService),
      );
      fuzzApp.post(
        '/api/v1/public/otp/send',
        validateBody(requestOtpBodySchema),
        createRequestPublicOtpHandler(mockPublicService),
      );
      fuzzApp.post(
        '/api/v1/public/otp/verify',
        validateBody(verifyOtpBodySchema),
        createVerifyPublicOtpHandler(mockPublicService),
      );
      fuzzApp.get(
        '/api/v1/public/cards/:publicId/google-wallet',
        createGetGoogleWalletSaveLinkHandler(mockWalletService),
      );
      fuzzApp.get('/api/v1/public/brand/:slug', createGetPublicBrandHandler(mockBrandService));
      fuzzApp.use(errorHandler);

      return fuzzApp;
    }

    const validCardPublicId = 'crd_0123456789abcdef0123456789abcdef0123';

    it('rejects hostile payloads, type confusion, and unknown fields on public POST/PATCH routes without 500s', async () => {
      const fuzzApp = createPublicFuzzApp();

      const hostileBodies: Array<Record<string, unknown>> = [
        {},
        { name: 'A', phone: '01012345678' },
        { name: 'X'.repeat(500), phone: '01012345678' },
        { name: '<script>alert(1)</script>', phone: "'; DROP TABLE customers;--" },
        { name: 'Valid Name', phone: '01012345678', extraAdminFlag: true },
        { name: ['array'], phone: 12345678, marketingConsent: 'yes' },
        { name: 'Test\u0000Null', phone: '01012345678' },
      ];

      for (const payload of hostileBodies) {
        const joinRes = await request(fuzzApp)
          .post('/api/v1/public/join/morning-coffee')
          .send(payload);
        expect(joinRes.status).toBeLessThan(500);
        expect(joinRes.status).toBe(400);

        const otpSendRes = await request(fuzzApp).post('/api/v1/public/otp/send').send(payload);
        expect(otpSendRes.status).toBe(400);

        const otpVerifyRes = await request(fuzzApp).post('/api/v1/public/otp/verify').send(payload);
        expect(otpVerifyRes.status).toBe(400);

        const consentRes = await request(fuzzApp)
          .patch(`/api/v1/public/cards/${validCardPublicId}/consent`)
          .send(payload);
        expect(consentRes.status).toBe(400);

        const dataReqRes = await request(fuzzApp)
          .post(`/api/v1/public/cards/${validCardPublicId}/data-request`)
          .send(payload);
        expect(dataReqRes.status).toBe(400);
      }

      // Raw JSON prototype pollution attempt must also be rejected with 400 and never pollute Object.prototype
      const protoRes = await request(fuzzApp)
        .post('/api/v1/public/join/morning-coffee')
        .set('Content-Type', 'application/json')
        .send('{"__proto__":{"polluted":true},"name":"Test","phone":"01012345678"}');
      expect(protoRes.status).toBe(400);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('rejects malformed card publicId and malformed brand slugs cleanly with 400', async () => {
      const fuzzApp = createPublicFuzzApp();
      const badCardIds = [
        '1',
        'crd_123',
        "crd_';DROP TABLE cards;--",
        'crd_' + 'z'.repeat(36),
        'crd_' + 'a'.repeat(100),
      ];

      for (const badId of badCardIds) {
        const encoded = encodeURIComponent(badId);
        const cardRes = await request(fuzzApp).get(`/api/v1/public/cards/${encoded}`);
        expect(cardRes.status).toBe(400);

        const walletRes = await request(fuzzApp).get(
          `/api/v1/public/cards/${encoded}/google-wallet`,
        );
        expect(walletRes.status).toBe(400);

        const dataReqRes = await request(fuzzApp)
          .post(`/api/v1/public/cards/${encoded}/data-request`)
          .send({ type: 'export' });
        expect(dataReqRes.status).toBe(400);
      }

      const brandRes = await request(fuzzApp).get('/api/v1/public/brand/%3Cscript%3E');
      expect(brandRes.status).toBe(400);
    });

    it('returns 400 INVALID_JSON on malformed JSON bodies without leaking stack traces in production', async () => {
      const prodApp = createApp({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.tany.eg',
        TRUST_PROXY: 1,
        ENABLE_API_DOCS: false,
      });

      const res = await request(prodApp)
        .post('/api/v1/public/join/test-slug')
        .set('Content-Type', 'application/json')
        .send('{"broken": ');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_JSON');
      expect(res.body.error.details).toBeUndefined();
    });
  });
});
