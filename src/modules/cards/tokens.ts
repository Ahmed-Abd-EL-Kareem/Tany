import crypto from 'node:crypto';
import { config } from '@/config/env.js';

export const CARD_PUBLIC_ID_PREFIX = 'crd_';
export const CARD_TOKEN_PREFIX = 'tok_';

/**
 * Generates an unguessable URL-safe public card ID for customer access and Google Wallet objects.
 * Uses 18 random bytes (144 bits of entropy) formatted as crd_<36 hex chars>.
 */
export function generateCardPublicId(): string {
  const random = crypto.randomBytes(18).toString('hex');
  return `${CARD_PUBLIC_ID_PREFIX}${random}`;
}

/**
 * Validates whether a given string matches the standard card public ID format.
 */
export function isValidCardPublicIdFormat(publicId: unknown): publicId is string {
  if (typeof publicId !== 'string') return false;
  return /^crd_[0-9a-f]{36}$/.test(publicId);
}

/**
 * Generates a cryptographically random plain card token shown in wallet QR / barcode.
 * Uses 24 random bytes (192 bits of entropy) formatted as tok_<48 hex chars>.
 */
export function generateCardToken(): string {
  const random = crypto.randomBytes(24).toString('hex');
  return `${CARD_TOKEN_PREFIX}${random}`;
}

/**
 * Validates whether a given string matches the standard plain card token format.
 */
export function isValidCardTokenFormat(token: unknown): token is string {
  if (typeof token !== 'string') return false;
  return /^tok_[0-9a-f]{48}$/.test(token);
}

/**
 * Computes an HMAC-SHA256 hash of the plain card token using CARD_TOKEN_SECRET.
 */
export function hashCardToken(token: string, secret: string = config.CARD_TOKEN_SECRET): string {
  if (!token || typeof token !== 'string') {
    throw new Error('Token must be a non-empty string');
  }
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
  if (!token || !storedHash || typeof token !== 'string' || typeof storedHash !== 'string') {
    return false;
  }

  const computedHash = hashCardToken(token, secret);
  const computedBuf = Buffer.from(computedHash, 'hex');
  const storedBuf = Buffer.from(storedHash, 'hex');

  if (computedBuf.length !== storedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuf, storedBuf);
}
