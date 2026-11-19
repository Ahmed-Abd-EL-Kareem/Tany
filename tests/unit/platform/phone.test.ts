import { describe, it, expect } from 'vitest';
import { normalizeEgyptianPhone, isValidEgyptianPhone } from '@/platform/phone.js';
import { BadRequestError } from '@/platform/errors.js';

describe('Egyptian Phone Normalization (E.164)', () => {
  describe('Standard Local Numbers', () => {
    it('normalizes Vodafone numbers (010)', () => {
      expect(normalizeEgyptianPhone('01012345678')).toBe('+201012345678');
    });

    it('normalizes Etisalat numbers (011)', () => {
      expect(normalizeEgyptianPhone('01123456789')).toBe('+201123456789');
    });

    it('normalizes Orange numbers (012)', () => {
      expect(normalizeEgyptianPhone('01234567890')).toBe('+201234567890');
    });

    it('normalizes WE numbers (015)', () => {
      expect(normalizeEgyptianPhone('01545678901')).toBe('+201545678901');
    });
  });

  describe('International & Country Code Variations', () => {
    it('handles +20 prefix', () => {
      expect(normalizeEgyptianPhone('+201012345678')).toBe('+201012345678');
    });

    it('handles 0020 prefix', () => {
      expect(normalizeEgyptianPhone('00201012345678')).toBe('+201012345678');
    });

    it('handles 20 prefix without plus', () => {
      expect(normalizeEgyptianPhone('201012345678')).toBe('+201012345678');
    });

    it('handles 10 digits starting with 1 (omitted leading 0)', () => {
      expect(normalizeEgyptianPhone('1012345678')).toBe('+201012345678');
    });
  });

  describe('Formatting & Symbols', () => {
    it('strips spaces, dashes, and parentheses', () => {
      expect(normalizeEgyptianPhone('(010) 1234-5678')).toBe('+201012345678');
      expect(normalizeEgyptianPhone('+20 10 1234 5678')).toBe('+201012345678');
      expect(normalizeEgyptianPhone('010.1234.5678')).toBe('+201012345678');
    });

    it('converts Eastern Arabic-Indic numerals (٠-٩) to ASCII', () => {
      expect(normalizeEgyptianPhone('٠١٠١٢٣٤٥٦٧٨')).toBe('+201012345678');
      expect(normalizeEgyptianPhone('+٢٠١٠١٢٣٤٥٦٧٨')).toBe('+201012345678');
    });
  });

  describe('Invalid Numbers & Rejections', () => {
    it('rejects invalid operator prefixes (013, 014, 016, 017, 018, 019)', () => {
      expect(() => normalizeEgyptianPhone('01312345678')).toThrow(BadRequestError);
      expect(() => normalizeEgyptianPhone('01412345678')).toThrow(BadRequestError);
      expect(() => normalizeEgyptianPhone('01612345678')).toThrow(BadRequestError);
      expect(() => normalizeEgyptianPhone('01712345678')).toThrow(BadRequestError);
    });

    it('rejects landlines and short codes', () => {
      expect(() => normalizeEgyptianPhone('0223456789')).toThrow(BadRequestError); // Cairo landline
      expect(() => normalizeEgyptianPhone('19000')).toThrow(BadRequestError);
    });

    it('rejects numbers that are too short or too long', () => {
      expect(() => normalizeEgyptianPhone('010123456')).toThrow(BadRequestError);
      expect(() => normalizeEgyptianPhone('010123456789999')).toThrow(BadRequestError);
    });

    it('rejects empty strings or invalid input types', () => {
      expect(() => normalizeEgyptianPhone('')).toThrow(BadRequestError);
      expect(() => normalizeEgyptianPhone('   ')).toThrow(BadRequestError);
    });
  });

  describe('isValidEgyptianPhone Helper', () => {
    it('returns true for valid Egyptian mobile numbers', () => {
      expect(isValidEgyptianPhone('01012345678')).toBe(true);
      expect(isValidEgyptianPhone('+201123456789')).toBe(true);
    });

    it('returns false for invalid inputs', () => {
      expect(isValidEgyptianPhone('01312345678')).toBe(false);
      expect(isValidEgyptianPhone('invalid')).toBe(false);
      expect(isValidEgyptianPhone('')).toBe(false);
    });
  });
});
