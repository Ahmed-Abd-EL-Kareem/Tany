import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { createWebhooksRouter, type WebhooksRouterDeps } from '@/routes/webhooks.js';
import { messageLogsRepository } from '@/modules/messaging/index.js';
import { errorHandler } from '@/middleware/error-handler.js';

function signPayload(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

function createTestWebhookApp(options: {
  verifyToken?: string;
  appSecret?: string;
  captureRawBody?: boolean;
  updateMessageLogStatus?: WebhooksRouterDeps['updateMessageLogStatus'];
  transitionSendStatus?: ReturnType<typeof vi.fn>;
}) {
  const app = express();
  if (options.captureRawBody ?? true) {
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
        },
      }),
    );
  } else {
    app.use(express.json());
  }

  const updateMessageLogStatus =
    options.updateMessageLogStatus ?? vi.fn().mockResolvedValue(undefined);
  const transitionSendStatus = options.transitionSendStatus ?? vi.fn().mockResolvedValue(undefined);

  app.use(
    '/api/v1',
    createWebhooksRouter({
      getConfig: () => ({
        WHATSAPP_VERIFY_TOKEN: options.verifyToken,
        WHATSAPP_APP_SECRET: options.appSecret,
      }),
      updateMessageLogStatus,
      transitionSendStatus: transitionSendStatus as WebhooksRouterDeps['transitionSendStatus'],
    }),
  );
  app.use(errorHandler);

  return { app, updateMessageLogStatus, transitionSendStatus };
}

describe('Routes / Webhooks WhatsApp', () => {
  const samplePayload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '109876543210',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              statuses: [
                {
                  id: 'wamid.test123',
                  status: 'delivered',
                  timestamp: '1732784400',
                  recipient_id: '201012345678',
                },
              ],
            },
          },
        ],
      },
    ],
  };

  describe('GET /api/v1/webhooks/whatsapp', () => {
    it('returns 403 when WHATSAPP_VERIFY_TOKEN is not configured', async () => {
      const { app } = createTestWebhookApp({ verifyToken: undefined });

      await request(app)
        .get('/api/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'tany_verify_token',
          'hub.challenge': '1158201444',
        })
        .expect(403);
    });

    it('returns 403 when verification token does not match', async () => {
      const { app } = createTestWebhookApp({ verifyToken: 'expected_token' });

      await request(app)
        .get('/api/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'wrong_token',
          'hub.challenge': '1158201444',
        })
        .expect(403);
    });

    it('returns 200 and echoes challenge when verify token matches', async () => {
      const { app } = createTestWebhookApp({ verifyToken: 'expected_token' });

      const res = await request(app)
        .get('/api/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'expected_token',
          'hub.challenge': '1158201444',
        })
        .expect(200);

      expect(res.text).toBe('1158201444');
    });
  });

  describe('POST /api/v1/webhooks/whatsapp', () => {
    it('returns 401 when WHATSAPP_APP_SECRET is not configured', async () => {
      const transitionSendStatus = vi.fn();
      const { app } = createTestWebhookApp({
        appSecret: undefined,
        transitionSendStatus,
      });

      await request(app).post('/api/v1/webhooks/whatsapp').send(samplePayload).expect(401);

      expect(transitionSendStatus).not.toHaveBeenCalled();
    });

    it('returns 401 when req.rawBody is missing', async () => {
      const secret = 'test_app_secret_123';
      const rawJson = JSON.stringify(samplePayload);
      const transitionSendStatus = vi.fn();
      const { app } = createTestWebhookApp({
        appSecret: secret,
        captureRawBody: false,
        transitionSendStatus,
      });

      await request(app)
        .post('/api/v1/webhooks/whatsapp')
        .set('x-hub-signature-256', signPayload(rawJson, secret))
        .set('Content-Type', 'application/json')
        .send(rawJson)
        .expect(401);

      expect(transitionSendStatus).not.toHaveBeenCalled();
    });

    it('returns 401 when x-hub-signature-256 is invalid or tampered', async () => {
      const secret = 'test_app_secret_123';
      const transitionSendStatus = vi.fn();
      const { app } = createTestWebhookApp({
        appSecret: secret,
        transitionSendStatus,
      });

      await request(app)
        .post('/api/v1/webhooks/whatsapp')
        .set('x-hub-signature-256', 'sha256=' + '0'.repeat(64))
        .send(samplePayload)
        .expect(401);

      expect(transitionSendStatus).not.toHaveBeenCalled();
    });

    it('returns 200 and updates message log and campaign send status for valid HMAC over rawBody', async () => {
      const secret = 'test_app_secret_123';
      const rawJson = JSON.stringify(samplePayload);
      const updateMessageLogStatus = vi.fn().mockResolvedValue(undefined);
      const transitionSendStatus = vi.fn().mockResolvedValue(undefined);
      const { app } = createTestWebhookApp({
        appSecret: secret,
        updateMessageLogStatus,
        transitionSendStatus,
      });

      const res = await request(app)
        .post('/api/v1/webhooks/whatsapp')
        .set('x-hub-signature-256', signPayload(rawJson, secret))
        .set('Content-Type', 'application/json')
        .send(rawJson)
        .expect(200);

      expect(res.body).toEqual({ received: true, processedStatuses: 1 });
      expect(updateMessageLogStatus).toHaveBeenCalledWith('wamid.test123', 'sent');
      expect(transitionSendStatus).toHaveBeenCalledWith({
        externalId: 'wamid.test123',
        toStatus: 'sent',
        errorMessage: 'WhatsApp delivery failed',
      });
    });

    it('delegates default log updates to monotonic messageLogsRepository.updateStatusByExternalId (SEC-07)', async () => {
      const secret = 'test_app_secret_123';
      const spy = vi.spyOn(messageLogsRepository, 'updateStatusByExternalId').mockResolvedValue(1);

      const app = express();
      app.use(
        express.json({
          verify: (req, _res, buf) => {
            (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
          },
        }),
      );
      app.use(
        '/api/v1',
        createWebhooksRouter({
          getConfig: () => ({ WHATSAPP_VERIFY_TOKEN: 'v', WHATSAPP_APP_SECRET: secret }),
          transitionSendStatus: vi.fn().mockResolvedValue({
            send: null,
            transitioned: false,
          }) as WebhooksRouterDeps['transitionSendStatus'],
        }),
      );

      const rawJson = JSON.stringify(samplePayload);
      try {
        await request(app)
          .post('/api/v1/webhooks/whatsapp')
          .set('x-hub-signature-256', signPayload(rawJson, secret))
          .set('Content-Type', 'application/json')
          .send(rawJson)
          .expect(200);

        expect(spy).toHaveBeenCalledWith('wamid.test123', 'sent');
      } finally {
        spy.mockRestore();
      }
    });
  });
});
