import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { config, type Env } from '@/config/env.js';
import { db } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { UnauthorizedError } from '@/platform/errors.js';
import { registerRoute } from '@/platform/openapi.js';
import {
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  parseMetaWebhookStatuses,
} from '@/modules/messaging/index.js';
import { campaignsRepository } from '@/modules/campaigns/index.js';

export interface WebhooksRouterDeps {
  getConfig?: () => Pick<Env, 'WHATSAPP_VERIFY_TOKEN' | 'WHATSAPP_APP_SECRET'>;
  updateMessageLogStatus?: (externalId: string, status: schema.MessageLogStatus) => Promise<void>;
  transitionSendStatus?: typeof campaignsRepository.transitionSendStatus;
}

export function createWebhooksRouter(deps: WebhooksRouterDeps = {}): Router {
  const router = Router();
  const resolveConfig = deps.getConfig ?? (() => config);
  const updateMessageLogStatus =
    deps.updateMessageLogStatus ??
    (async (externalId: string, status: schema.MessageLogStatus) => {
      await db
        .update(schema.messageLogs)
        .set({ status })
        .where(eq(schema.messageLogs.externalId, externalId));
    });
  const transitionSendStatus =
    deps.transitionSendStatus ?? campaignsRepository.transitionSendStatus.bind(campaignsRepository);

  router.get('/webhooks/whatsapp', (req: Request, res: Response): void => {
    const verifyToken = resolveConfig().WHATSAPP_VERIFY_TOKEN;
    if (!verifyToken) {
      res.status(403).send('Forbidden: Webhook verify token not configured');
      return;
    }
    const challenge = verifyMetaWebhookChallenge(req.query, verifyToken);

    if (challenge !== null) {
      res.status(200).send(challenge);
      return;
    }

    res.status(403).send('Forbidden');
  });

  router.post(
    '/webhooks/whatsapp',
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const signatureHeader = req.headers['x-hub-signature-256'];
        const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
        const appSecret = resolveConfig().WHATSAPP_APP_SECRET;

        if (!appSecret) {
          throw new UnauthorizedError(
            'WhatsApp webhook signature verification secret is not configured',
          );
        }

        const reqWithRaw = req as Request & { rawBody?: Buffer };
        if (!reqWithRaw.rawBody) {
          throw new UnauthorizedError('Missing raw request body for signature verification');
        }
        const rawBody = reqWithRaw.rawBody.toString('utf-8');

        const isValid = verifyMetaWebhookSignature(rawBody, signature, appSecret);
        if (!isValid) {
          throw new UnauthorizedError('Invalid X-Hub-Signature-256 signature');
        }

        const statuses = parseMetaWebhookStatuses(req.body);

        for (const update of statuses) {
          // Update messageLogs with latest status (sent, delivered, read, failed)
          const messageLogStatus: schema.MessageLogStatus =
            update.status === 'failed' ? 'failed' : 'sent';
          await updateMessageLogStatus(update.id, messageLogStatus);

          // Correlate with campaignSends and atomically transition counters without drift (TNY-033, TNY-040)
          const toStatus = update.status === 'failed' ? 'failed' : 'sent';
          if (
            update.status === 'failed' ||
            update.status === 'delivered' ||
            update.status === 'read' ||
            update.status === 'sent'
          ) {
            await transitionSendStatus({
              externalId: update.id,
              toStatus,
              errorMessage: update.errors?.[0]?.message || 'WhatsApp delivery failed',
            });
          }
        }

        res.status(200).json({ received: true, processedStatuses: statuses.length });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const webhooksRouter = createWebhooksRouter();

export const whatsappWebhookQuerySchema = z.object({
  'hub.mode': z.string().openapi({
    example: 'subscribe',
    description: 'Meta webhook mode',
  }),
  'hub.verify_token': z.string().openapi({
    example: 'my_meta_verify_token_123',
    description: 'Verification token configured in dashboard',
  }),
  'hub.challenge': z.string().openapi({
    example: '1158201444',
    description: 'Challenge number echoed back on success',
  }),
});

export const whatsappWebhookHeadersSchema = z.object({
  'x-hub-signature-256': z.string().openapi({
    example: 'sha256=d3b07384d113edec49eaa6238ad5ff00...',
    description: 'HMAC-SHA256 signature calculated with Meta App Secret',
  }),
  'x-request-id': z.string().optional().openapi({
    example: 'req_01hy4abc123',
    description: 'Request correlation ID',
  }),
});

export const whatsappWebhookBodySchema = z
  .object({
    object: z.string().openapi({ example: 'whatsapp_business_account' }),
    entry: z.array(z.record(z.string(), z.unknown())).openapi({
      description: 'Webhook event entry records from WhatsApp Cloud API',
    }),
  })
  .openapi({
    example: {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '109876543210',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: '201000000000',
                  phone_number_id: '109876543210',
                },
                statuses: [
                  {
                    id: 'wamid.HBgLMjAxMDU1...=',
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
    },
  });

registerRoute({
  method: 'get',
  path: '/api/v1/webhooks/whatsapp',
  summary: 'Verify WhatsApp Cloud API Webhook Subscription',
  description:
    'Handles Meta hub.challenge verification when subscribing WhatsApp Cloud API webhooks.',
  tags: ['Webhooks'],
  request: {
    query: whatsappWebhookQuerySchema,
  },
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
  description:
    'Receives signed status callback webhooks from Meta Graph API (sent, delivered, read, failed).',
  tags: ['Webhooks'],
  request: {
    headers: whatsappWebhookHeadersSchema,
    body: {
      description: 'Signed WhatsApp Cloud API delivery & status update notification',
      content: {
        'application/json': {
          schema: whatsappWebhookBodySchema,
          example: {
            object: 'whatsapp_business_account',
            entry: [
              {
                id: '109876543210',
                changes: [
                  {
                    field: 'messages',
                    value: {
                      messaging_product: 'whatsapp',
                      metadata: {
                        display_phone_number: '201000000000',
                        phone_number_id: '109876543210',
                      },
                      statuses: [
                        {
                          id: 'wamid.HBgLMjAxMDU1...=',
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
          },
        },
      },
    },
  },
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
