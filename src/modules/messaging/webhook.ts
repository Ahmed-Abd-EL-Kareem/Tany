import { createHmac, timingSafeEqual } from 'node:crypto';
import { logger } from '@/config/logger.js';

export interface MetaWebhookChallengeQuery {
  'hub.mode'?: string;
  'hub.verify_token'?: string;
  'hub.challenge'?: string;
}

export interface MetaWebhookStatus {
  id: string; // Meta message ID (wamid.HBg...)
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  recipient_id: string;
  errors?: Array<{ code: number; title: string; message?: string }>;
}

/**
 * Verifies the GET challenge request Meta sends when subscribing/configuring a webhook.
 */
export function verifyMetaWebhookChallenge(
  query: MetaWebhookChallengeQuery,
  expectedVerifyToken: string,
): string | null {
  if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === expectedVerifyToken) {
    return query['hub.challenge'] ?? null;
  }
  return null;
}

/**
 * Cryptographically verifies the X-Hub-Signature-256 header using the Meta app secret.
 */
export function verifyMetaWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) {
    return false;
  }

  const expectedPrefix = 'sha256=';
  if (!signatureHeader.startsWith(expectedPrefix)) {
    return false;
  }

  const signatureHash = signatureHeader.slice(expectedPrefix.length);
  const hmac = createHmac('sha256', appSecret);
  const digest = hmac.update(rawBody).digest('hex');

  if (digest.length !== signatureHash.length) {
    return false;
  }

  return timingSafeEqual(Buffer.from(digest), Buffer.from(signatureHash));
}

/**
 * Extracts delivery status updates from a Meta WhatsApp webhook payload.
 */
export function parseMetaWebhookStatuses(body: unknown): MetaWebhookStatus[] {
  const statuses: MetaWebhookStatus[] = [];
  try {
    const raw = body as Record<string, unknown> | null;
    const entries = Array.isArray(raw?.entry) ? raw.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        if (change?.field === 'messages') {
          const valueStatuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
          for (const s of valueStatuses) {
            if (s?.id && s?.status) {
              statuses.push({
                id: s.id,
                status: s.status,
                timestamp: s.timestamp,
                recipient_id: s.recipient_id,
                errors: s.errors,
              });
            }
          }
        }
      }
    }
  } catch (err) {
    logger.error({ err }, 'Failed to parse Meta webhook statuses');
  }
  return statuses;
}
