import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { type Request, type Response } from 'express';
import request from 'supertest';
import type { Breadcrumb, ErrorEvent } from '@sentry/node';
import {
  initSentry,
  scrubSentryEvent,
  scrubSentryBreadcrumb,
  captureException,
  flushSentry,
  resetSentryForTesting,
  type SentrySdkLike,
} from '@/platform/sentry.js';
import { createErrorHandler } from '@/middleware/error-handler.js';
import { BadRequestError } from '@/platform/errors.js';

describe('Platform / Sentry Monitoring & PII Scrubbing (Step 10.5)', () => {
  beforeEach(() => {
    resetSentryForTesting();
    vi.clearAllMocks();
  });

  describe('initSentry conditional initialization', () => {
    it('does not initialize Sentry when SENTRY_DSN is empty or undefined', () => {
      const mockSdk: SentrySdkLike = {
        init: vi.fn(),
        withScope: vi.fn(),
        captureException: vi.fn(),
        flush: vi.fn().mockResolvedValue(true),
      };

      expect(
        initSentry(
          { NODE_ENV: 'production', SENTRY_DSN: undefined, SENTRY_TRACES_SAMPLE_RATE: 0 },
          mockSdk,
        ),
      ).toBe(false);
      expect(
        initSentry(
          { NODE_ENV: 'production', SENTRY_DSN: '   ', SENTRY_TRACES_SAMPLE_RATE: 0 },
          mockSdk,
        ),
      ).toBe(false);
      expect(mockSdk.init).not.toHaveBeenCalled();
    });

    it('does not initialize Sentry in test environment even if DSN is set', () => {
      const mockSdk: SentrySdkLike = {
        init: vi.fn(),
        withScope: vi.fn(),
        captureException: vi.fn(),
        flush: vi.fn().mockResolvedValue(true),
      };

      expect(
        initSentry(
          {
            NODE_ENV: 'test',
            SENTRY_DSN: 'https://key@o123.ingest.sentry.io/456',
            SENTRY_TRACES_SAMPLE_RATE: 0,
          },
          mockSdk,
        ),
      ).toBe(false);
      expect(mockSdk.init).not.toHaveBeenCalled();
    });

    it('initializes Sentry once with strict dataCollection PII disabled when valid DSN is set in production', async () => {
      const mockSdk: SentrySdkLike = {
        init: vi.fn(),
        withScope: vi.fn((cb) => cb({ setTag: vi.fn(), setExtras: vi.fn() })),
        captureException: vi.fn().mockReturnValue('evt_1'),
        flush: vi.fn().mockResolvedValue(true),
      };

      const dsn = 'https://publicKey@o123.ingest.sentry.io/456';
      expect(
        initSentry(
          { NODE_ENV: 'production', SENTRY_DSN: dsn, SENTRY_TRACES_SAMPLE_RATE: 0 },
          mockSdk,
        ),
      ).toBe(true);
      // Calling initSentry a second time is a no-op
      expect(
        initSentry(
          { NODE_ENV: 'production', SENTRY_DSN: dsn, SENTRY_TRACES_SAMPLE_RATE: 0 },
          mockSdk,
        ),
      ).toBe(true);

      expect(mockSdk.init).toHaveBeenCalledTimes(1);
      expect(mockSdk.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn,
          environment: 'production',
          dataCollection: expect.objectContaining({
            userInfo: false,
            cookies: false,
            httpBodies: [],
            databaseQueryData: false,
          }),
          tracesSampleRate: 0,
          beforeSend: expect.any(Function),
          beforeBreadcrumb: expect.any(Function),
        }),
      );

      captureException(new Error('Boom'), { requestId: 'req_1', method: 'GET', path: '/api/v1/x' });
      expect(mockSdk.captureException).toHaveBeenCalledTimes(1);

      await flushSentry(1000);
      expect(mockSdk.flush).toHaveBeenCalledWith(1000);
    });
  });

  describe('PII scrubbing (beforeSend & beforeBreadcrumb)', () => {
    it('strips auth headers, cookies, user PII, and masks phone/email strings', () => {
      const dirtyEvent = {
        message: 'Failed for +201012345678 and user@example.com with Bearer secret_jwt_token',
        user: {
          id: 'usr_1',
          email: 'owner@tany.eg',
          ip_address: '197.55.1.1',
          username: 'ahmed',
        },
        request: {
          headers: {
            authorization: 'Bearer top_secret_token',
            cookie: 'tany.session_token=abc123',
            'x-request-id': 'req_123',
          },
          cookies: { 'tany.session_token': 'abc123' },
          data: {
            phone: '+201099887766',
            password: 'MySecretPassword123!',
            nested: {
              cardToken: 'ctk_secret',
              note: 'VIP customer',
            },
          },
        },
        exception: {
          values: [
            {
              type: 'Error',
              value: 'Duplicate phone 01012345678 for alice@cafe.eg',
            },
          ],
        },
        extra: {
          apiKey: 'sk_live_123',
          safeCount: 5,
        },
      } as unknown as ErrorEvent;

      const clean = scrubSentryEvent(dirtyEvent);

      expect(clean.message).toBe(
        'Failed for [REDACTED_PHONE] and [REDACTED_EMAIL] with Bearer [REDACTED]',
      );
      expect(clean.user).toEqual({ id: 'usr_1' });
      expect(clean.request?.headers).toEqual({
        authorization: '[REDACTED]',
        cookie: '[REDACTED]',
        'x-request-id': 'req_123',
      });
      expect(clean.request?.cookies).toEqual({ redacted: '[REDACTED]' });
      expect(clean.request?.data).toEqual({
        phone: '[REDACTED]',
        password: '[REDACTED]',
        nested: {
          cardToken: '[REDACTED]',
          note: 'VIP customer',
        },
      });
      expect(clean.exception?.values?.[0]?.value).toBe(
        'Duplicate phone [REDACTED_PHONE] for [REDACTED_EMAIL]',
      );
      expect(clean.extra).toEqual({
        apiKey: '[REDACTED]',
        safeCount: 5,
      });
    });

    it('scrubs sensitive keys and phone numbers from breadcrumbs', () => {
      const dirtyBreadcrumb = {
        category: 'http',
        message: 'POST /api/v1/public/join phone +201112223334',
        data: {
          phone: '01112223334',
          statusCode: 500,
        },
      } as unknown as Breadcrumb;

      const clean = scrubSentryBreadcrumb(dirtyBreadcrumb);
      expect(clean.message).toBe('POST /api/v1/public/join phone [REDACTED_PHONE]');
      expect(clean.data).toEqual({
        phone: '[REDACTED]',
        statusCode: 500,
      });
    });
  });

  describe('errorHandler Sentry reporting', () => {
    it('reports unhandled 500 errors to Sentry and ignores 4xx AppErrors', async () => {
      const captureSpy = vi.fn();
      const app = express();
      app.use((req, _res, next) => {
        req.id = 'req_sentry_test';
        next();
      });
      app.get('/app-err', (_req: Request, _res: Response) => {
        throw new BadRequestError('Invalid request');
      });
      app.get('/boom', (_req: Request, _res: Response) => {
        throw new Error('Unexpected DB failure');
      });
      app.use(createErrorHandler({ captureException: captureSpy }));

      await request(app).get('/app-err').expect(400);
      expect(captureSpy).not.toHaveBeenCalled();

      await request(app).get('/boom').expect(500);
      expect(captureSpy).toHaveBeenCalledTimes(1);
      expect(captureSpy).toHaveBeenCalledWith(expect.any(Error), {
        requestId: 'req_sentry_test',
        method: 'GET',
        path: '/boom',
      });
    });
  });
});
