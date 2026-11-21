import { z } from 'zod';
import crypto from 'node:crypto';
import '@/platform/openapi.js';

export const googleCallbackBodySchema = z.object({
  eventType: z
    .enum(['save', 'del', 'delete'])
    .openapi({ example: 'save', description: 'Google Wallet pass event type' }),
  objectId: z
    .string()
    .min(1)
    .openapi({
      example: '3388000000023247971.tany_dev_card_1',
      description: 'Google Wallet pass object ID',
    }),
  classId: z
    .string()
    .optional()
    .openapi({
      example: '3388000000023247971.tany_dev_prog_1',
      description: 'Optional Google Wallet class ID',
    }),
});

export const googleCallbackResponseSchema = z.object({
  data: z.object({
    received: z.boolean().openapi({ example: true }),
    eventType: z.string().openapi({ example: 'save' }),
    objectId: z.string().openapi({ example: '3388000000023247971.tany_dev_card_1' }),
  }),
});

export type GoogleCallbackBody = z.infer<typeof googleCallbackBodySchema>;
export type GoogleCallbackResponse = z.infer<typeof googleCallbackResponseSchema>;

export function verifyCallbackSignature(
  signatureHeader: string | undefined,
  body: unknown,
  secret: string
): boolean {
  if (!signatureHeader || !secret || typeof signatureHeader !== 'string') {
    return false;
  }

  // Support direct secret token matching (e.g. Bearer <token>) or HMAC-SHA256 signature
  const cleanHeader = signatureHeader.replace(/^Bearer\s+/i, '').replace(/^sha256=/i, '').trim();

  // If header directly matches secret token
  if (cleanHeader.length === secret.length) {
    const isTokenMatch = crypto.timingSafeEqual(
      Buffer.from(cleanHeader, 'utf-8'),
      Buffer.from(secret, 'utf-8')
    );
    if (isTokenMatch) return true;
  }

  // Otherwise check HMAC-SHA256
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  const expectedHmac = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  if (cleanHeader.length !== expectedHmac.length) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(cleanHeader, 'utf-8'),
    Buffer.from(expectedHmac, 'utf-8')
  );
}
