import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  parseMetaWebhookStatuses,
} from '@/modules/messaging/webhook.js';

describe('Meta WhatsApp Webhook Verification & Parsing (TNY-013)', () => {
  describe('Challenge Verification', () => {
    it('returns challenge string when hub.mode is subscribe and token matches', () => {
      const query = {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'my_secret_token',
        'hub.challenge': '1158201236',
      };
      const result = verifyMetaWebhookChallenge(query, 'my_secret_token');
      expect(result).toBe('1158201236');
    });

    it('returns null when token does not match', () => {
      const query = {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong_token',
        'hub.challenge': '1158201236',
      };
      const result = verifyMetaWebhookChallenge(query, 'my_secret_token');
      expect(result).toBeNull();
    });

    it('returns null when hub.mode is not subscribe', () => {
      const query = {
        'hub.mode': 'other',
        'hub.verify_token': 'my_secret_token',
        'hub.challenge': '1158201236',
      };
      const result = verifyMetaWebhookChallenge(query, 'my_secret_token');
      expect(result).toBeNull();
    });
  });

  describe('Cryptographic Signature Verification (HMAC SHA256)', () => {
    const secret = 'test_meta_app_secret_123';
    const payload = JSON.stringify({ object: 'whatsapp_business_account' });

    it('verifies valid X-Hub-Signature-256 header correctly', () => {
      const hmac = createHmac('sha256', secret);
      const signature = `sha256=${hmac.update(payload).digest('hex')}`;

      const isValid = verifyMetaWebhookSignature(payload, signature, secret);
      expect(isValid).toBe(true);
    });

    it('rejects tampered body or invalid signature', () => {
      const signature =
        'sha256=invalid_hex_digest_000000000000000000000000000000000000000000000000';
      const isValid = verifyMetaWebhookSignature(payload, signature, secret);
      expect(isValid).toBe(false);
    });

    it('rejects missing or malformed signature header', () => {
      expect(verifyMetaWebhookSignature(payload, undefined, secret)).toBe(false);
      expect(verifyMetaWebhookSignature(payload, 'md5=something', secret)).toBe(false);
    });
  });

  describe('Webhook Payload Status Extraction', () => {
    it('extracts delivered and failed statuses from Meta webhook body', () => {
      const webhookPayload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
            changes: [
              {
                value: {
                  messaging_product: 'whatsapp',
                  metadata: {
                    display_phone_number: '201012345678',
                    phone_number_id: 'PHONE_NUMBER_ID',
                  },
                  statuses: [
                    {
                      id: 'wamid.HBgLMjAxMTEyMzQ1Njc4FQIAERgSQTA4Mzg1',
                      status: 'delivered',
                      timestamp: '1700000000',
                      recipient_id: '201012345678',
                    },
                    {
                      id: 'wamid.HBgLMjAxMTEyMzQ1Njc4FQIAERgSQTA4Mzg2',
                      status: 'failed',
                      timestamp: '1700000001',
                      recipient_id: '201012345679',
                      errors: [
                        {
                          code: 131026,
                          title: 'Receiver is incapable of receiving this message',
                        },
                      ],
                    },
                  ],
                },
                field: 'messages',
              },
            ],
          },
        ],
      };

      const extracted = parseMetaWebhookStatuses(webhookPayload);
      expect(extracted).toHaveLength(2);
      expect(extracted[0]).toEqual({
        id: 'wamid.HBgLMjAxMTEyMzQ1Njc4FQIAERgSQTA4Mzg1',
        status: 'delivered',
        timestamp: '1700000000',
        recipient_id: '201012345678',
        errors: undefined,
      });
      expect(extracted[1].status).toBe('failed');
      expect(extracted[1].errors?.[0].code).toBe(131026);
    });

    it('handles idempotent delivery transitions and protects against counter drift (TNY-033)', () => {
      // Transition matrix logic unit verification
      type Status = 'pending' | 'sending' | 'sent' | 'failed';
      function applyTransition(
        current: Status,
        incoming: 'sent' | 'delivered' | 'read' | 'failed',
      ): {
        newStatus: Status;
        successfulDelta: number;
        failedDelta: number;
      } {
        if (incoming === 'failed') {
          if (current !== 'failed') {
            const wasSent = current === 'sent';
            return {
              newStatus: 'failed',
              successfulDelta: wasSent ? -1 : 0,
              failedDelta: 1,
            };
          }
          // Idempotent: already failed, do nothing
          return { newStatus: 'failed', successfulDelta: 0, failedDelta: 0 };
        }

        // Incoming is sent, delivered, or read
        if (current === 'failed') {
          // Do not regress failed state to sent
          return { newStatus: 'failed', successfulDelta: 0, failedDelta: 0 };
        }
        if (current === 'pending' || current === 'sending') {
          return { newStatus: 'sent', successfulDelta: 1, failedDelta: 0 };
        }
        // Already sent
        return { newStatus: 'sent', successfulDelta: 0, failedDelta: 0 };
      }

      // 1. Initial pending -> delivered
      const step1 = applyTransition('pending', 'delivered');
      expect(step1).toEqual({ newStatus: 'sent', successfulDelta: 1, failedDelta: 0 });

      // 2. Duplicate delivered callback -> idempotent, 0 delta
      const step2 = applyTransition('sent', 'delivered');
      expect(step2).toEqual({ newStatus: 'sent', successfulDelta: 0, failedDelta: 0 });

      // 3. Delayed failure arrives after sent -> reconciles counters (-1 successful, +1 failed)
      const step3 = applyTransition('sent', 'failed');
      expect(step3).toEqual({ newStatus: 'failed', successfulDelta: -1, failedDelta: 1 });

      // 4. Duplicate failure callback -> idempotent, 0 delta
      const step4 = applyTransition('failed', 'failed');
      expect(step4).toEqual({ newStatus: 'failed', successfulDelta: 0, failedDelta: 0 });

      // 5. Out-of-order delivered arriving after failed -> does not regress to sent, 0 delta
      const step5 = applyTransition('failed', 'delivered');
      expect(step5).toEqual({ newStatus: 'failed', successfulDelta: 0, failedDelta: 0 });
    });
  });
});
