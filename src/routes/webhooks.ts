import { Router, type Request, type Response, type NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { config } from '@/config/env.js';
import { db } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { UnauthorizedError } from '@/platform/errors.js';
import { registerRoute } from '@/platform/openapi.js';
import {
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  parseMetaWebhookStatuses,
} from '@/modules/messaging/webhook.js';

export const webhooksRouter = Router();

registerRoute({
  method: 'get',
  path: '/api/v1/webhooks/whatsapp',
  summary: 'Verify WhatsApp Cloud API Webhook Subscription',
  description: 'Handles Meta hub.challenge verification when subscribing WhatsApp Cloud API webhooks.',
  tags: ['Webhooks'],
  responses: {
    200: {
      description: 'Webhook verification challenge response',
      content: { 'text/plain': { schema: { type: 'string' } } },
    },
    403: {
      description: 'Verification token mismatch or invalid mode',
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/webhooks/whatsapp',
  summary: 'Receive WhatsApp Cloud API Delivery & Message Status Updates',
  description: 'Receives signed status callback webhooks from Meta Graph API (sent, delivered, read, failed).',
  tags: ['Webhooks'],
  responses: {
    200: {
      description: 'Webhook acknowledged',
      content: { 'application/json': { schema: { type: 'object' } } },
    },
    401: {
      description: 'Invalid X-Hub-Signature-256 signature',
    },
  },
});

webhooksRouter.get(
  '/webhooks/whatsapp',
  (req: Request, res: Response): void => {
    const verifyToken = config.WHATSAPP_VERIFY_TOKEN || 'tany_verify_token';
    const challenge = verifyMetaWebhookChallenge(req.query, verifyToken);

    if (challenge !== null) {
      res.status(200).send(challenge);
      return;
    }

    res.status(403).send('Forbidden');
  },
);

webhooksRouter.post(
  '/webhooks/whatsapp',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const signatureHeader = req.headers['x-hub-signature-256'];
      const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
      const appSecret = config.WHATSAPP_APP_SECRET;

      const reqWithRaw = req as Request & { rawBody?: Buffer };
      const rawBody = reqWithRaw.rawBody
        ? reqWithRaw.rawBody.toString('utf-8')
        : JSON.stringify(req.body ?? {});

      // In production, or when appSecret is provided, enforce valid HMAC signature
      if (appSecret) {
        const isValid = verifyMetaWebhookSignature(rawBody, signature, appSecret);
        if (!isValid) {
          throw new UnauthorizedError('Invalid X-Hub-Signature-256 signature');
        }
      }

      const statuses = parseMetaWebhookStatuses(req.body);

      for (const update of statuses) {
        // Update messageLogs with latest status
        if (update.status === 'failed') {
          await db
            .update(schema.messageLogs)
            .set({ status: 'failed' })
            .where(eq(schema.messageLogs.externalId, update.id));
        }

        // Also correlate with campaignSends if applicable
        if (update.status === 'failed') {
          await db
            .update(schema.campaignSends)
            .set({
              status: 'failed',
              errorMessage: update.errors?.[0]?.message || 'WhatsApp delivery failed',
            })
            .where(eq(schema.campaignSends.externalId, update.id));
        }
      }

      res.status(200).json({ received: true, processedStatuses: statuses.length });
    } catch (err) {
      next(err);
    }
  },
);
