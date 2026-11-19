import crypto from 'node:crypto';
import { config } from '@/config/env.js';

/**
 * Generates an unguessable URL-safe public card ID for customer access and Google Wallet objects.
 */
export function generateCardPublicId(): string {
  // 18 bytes random = 36 hex chars, unguessable entropy
  const random = crypto.randomBytes(18).toString('hex');
  return `crd_${random}`;
}

/**
 * Generates a cryptographically random plain card token shown in wallet QR / barcode.
 */
export function generateCardToken(): string {
  // 24 bytes random = 48 hex chars
  const random = crypto.randomBytes(24).toString('hex');
  return `tok_${random}`;
}

/**
 * Computes an HMAC-SHA256 hash of the plain card token using CARD_TOKEN_SECRET.
 */
export function hashCardToken(token: string, secret: string = config.CARD_TOKEN_SECRET): string {
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

/**
 * Timing-safe comparison of a plain card token against a stored HMAC hash.
 */
export function verifyCardToken(
  token: string,
  storedHash: string,
  secret: string = config.CARD_TOKEN_SECRET,
): boolean {
  const computedHash = hashCardToken(token, secret);
  const computedBuf = Buffer.from(computedHash, 'hex');
  const storedBuf = Buffer.from(storedHash, 'hex');

  if (computedBuf.length !== storedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuf, storedBuf);
}
