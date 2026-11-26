import { describe, it, expect } from 'vitest';
import {
  generateCardPublicId,
  isValidCardPublicIdFormat,
  generateCardToken,
  isValidCardTokenFormat,
  hashCardToken,
  verifyCardToken,
  CARD_PUBLIC_ID_PREFIX,
  CARD_TOKEN_PREFIX,
} from '@/modules/cards/tokens.js';

describe('Card Tokens and Identifiers', () => {
  describe('generateCardPublicId', () => {
    it('generates a public ID with correct crd_ prefix and 36 hex chars (40 total chars)', () => {
      const publicId = generateCardPublicId();
      expect(publicId.startsWith(CARD_PUBLIC_ID_PREFIX)).toBe(true);
      expect(publicId).toHaveLength(40);
      expect(isValidCardPublicIdFormat(publicId)).toBe(true);
    });

    it('generates unique public IDs across successive invocations', () => {
      const ids = new Set(Array.from({ length: 50 }, () => generateCardPublicId()));
      expect(ids.size).toBe(50);
    });
  });

  describe('isValidCardPublicIdFormat', () => {
    it('accepts properly formatted public IDs', () => {
      const valid = 'crd_0123456789abcdef0123456789abcdef0123';
      expect(isValidCardPublicIdFormat(valid)).toBe(true);
    });

    it('rejects invalid inputs', () => {
      expect(isValidCardPublicIdFormat(null)).toBe(false);
      expect(isValidCardPublicIdFormat(undefined)).toBe(false);
      expect(isValidCardPublicIdFormat(12345)).toBe(false);
      expect(isValidCardPublicIdFormat('')).toBe(false);
      expect(isValidCardPublicIdFormat('tok_0123456789abcdef0123456789abcdef0123')).toBe(false);
      expect(isValidCardPublicIdFormat('crd_0123456789abcdef')).toBe(false); // too short
      expect(isValidCardPublicIdFormat('crd_0123456789abcdef0123456789abcdef0123extra')).toBe(
        false,
      ); // too long
      expect(isValidCardPublicIdFormat('crd_0123456789ABCDEF0123456789ABCDEF0123')).toBe(false); // uppercase hex
      expect(isValidCardPublicIdFormat('crd_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz')).toBe(false); // non-hex
    });
  });

  describe('generateCardToken', () => {
    it('generates a card token with correct tok_ prefix and 48 hex chars (52 total chars)', () => {
      const token = generateCardToken();
      expect(token.startsWith(CARD_TOKEN_PREFIX)).toBe(true);
      expect(token).toHaveLength(52);
      expect(isValidCardTokenFormat(token)).toBe(true);
    });

    it('generates unique tokens across successive invocations', () => {
      const tokens = new Set(Array.from({ length: 50 }, () => generateCardToken()));
      expect(tokens.size).toBe(50);
    });
  });

  describe('isValidCardTokenFormat', () => {
    it('accepts properly formatted card tokens', () => {
      const valid = 'tok_0123456789abcdef0123456789abcdef0123456789abcdef';
      expect(valid.slice(4)).toHaveLength(48);
      expect(isValidCardTokenFormat(valid)).toBe(true);
      expect(isValidCardTokenFormat(generateCardToken())).toBe(true);
    });

    it('rejects invalid inputs', () => {
      expect(isValidCardTokenFormat(null)).toBe(false);
      expect(isValidCardTokenFormat(undefined)).toBe(false);
      expect(isValidCardTokenFormat(12345)).toBe(false);
      expect(isValidCardTokenFormat('')).toBe(false);
      expect(isValidCardTokenFormat('crd_0123456789abcdef0123456789abcdef0123456789abcdef')).toBe(
        false,
      );
      expect(isValidCardTokenFormat('tok_0123456789abcdef')).toBe(false); // too short
      expect(
        isValidCardTokenFormat('tok_0123456789abcdef0123456789abcdef0123456789abcdef9999'),
      ).toBe(false); // too long
      expect(isValidCardTokenFormat('tok_0123456789ABCDEF0123456789abcdef0123456789abcdef')).toBe(
        false,
      ); // uppercase hex
      expect(isValidCardTokenFormat('tok_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz')).toBe(
        false,
      ); // non-hex
    });
  });

  describe('hashCardToken', () => {
    it('computes consistent HMAC-SHA256 hex digest for given token and secret', () => {
      const token = 'tok_111122223333444455556666777788889999aaaabbbbcccc';
      const secret = 'custom-secret-key';
      const hash1 = hashCardToken(token, secret);
      const hash2 = hashCardToken(token, secret);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64); // SHA-256 hex digest is 32 bytes = 64 hex characters
    });

    it('produces different hashes for different tokens', () => {
      const secret = 'custom-secret-key';
      const hashA = hashCardToken('tok_111122223333444455556666777788889999aaaabbbbcccc', secret);
      const hashB = hashCardToken('tok_999988887777666655554444333322221111ffffddddcccc', secret);

      expect(hashA).not.toBe(hashB);
    });

    it('produces different hashes for different secrets', () => {
      const token = 'tok_111122223333444455556666777788889999aaaabbbbcccc';
      const hashA = hashCardToken(token, 'secret-1');
      const hashB = hashCardToken(token, 'secret-2');

      expect(hashA).not.toBe(hashB);
    });

    it('throws error when token is empty or invalid', () => {
      expect(() => hashCardToken('')).toThrow('Token must be a non-empty string');
      expect(() => hashCardToken(null as unknown as string)).toThrow(
        'Token must be a non-empty string',
      );
    });
  });

  describe('verifyCardToken', () => {
    it('returns true when token matches stored HMAC hash', () => {
      const token = generateCardToken();
      const secret = 'test-secret';
      const hash = hashCardToken(token, secret);

      expect(verifyCardToken(token, hash, secret)).toBe(true);
    });

    it('returns false when token does not match stored HMAC hash', () => {
      const token = generateCardToken();
      const wrongToken = generateCardToken();
      const secret = 'test-secret';
      const hash = hashCardToken(token, secret);

      expect(verifyCardToken(wrongToken, hash, secret)).toBe(false);
    });

    it('returns false when secret does not match', () => {
      const token = generateCardToken();
      const hash = hashCardToken(token, 'secret-a');

      expect(verifyCardToken(token, hash, 'secret-b')).toBe(false);
    });

    it('returns false when given invalid or malformed hash / token', () => {
      expect(verifyCardToken('', 'hash')).toBe(false);
      expect(verifyCardToken('token', '')).toBe(false);
      expect(verifyCardToken(null as unknown as string, 'hash')).toBe(false);
      expect(verifyCardToken('token', null as unknown as string)).toBe(false);
      expect(verifyCardToken('token', 'not-a-hex-hash-of-32-bytes')).toBe(false);
    });
  });
});
