import { describe, it, expect } from 'vitest';
import {
  normalizeHex,
  isValidHex,
  hexToRgb,
  getRelativeLuminance,
  getContrastRatio,
  assertContrast,
} from '@/modules/brand/wcag.js';
import { BadRequestError } from '@/platform/errors.js';

describe('Brand Module / WCAG Contrast & Hex Utilities', () => {
  describe('normalizeHex', () => {
    it('normalizes 6-digit lowercase hex to uppercase', () => {
      expect(normalizeHex('#18181b')).toBe('#18181B');
      expect(normalizeHex('#ffffff')).toBe('#FFFFFF');
    });

    it('expands 3-digit shorthand hex to 6-digit uppercase', () => {
      expect(normalizeHex('#000')).toBe('#000000');
      expect(normalizeHex('#fff')).toBe('#FFFFFF');
      expect(normalizeHex('#f00')).toBe('#FF0000');
      expect(normalizeHex('#abc')).toBe('#AABBCC');
    });

    it('trims whitespace', () => {
      expect(normalizeHex('  #123456  ')).toBe('#123456');
    });

    it('throws BadRequestError on invalid hex strings', () => {
      expect(() => normalizeHex('')).toThrow(BadRequestError);
      expect(() => normalizeHex('123456')).toThrow(BadRequestError); // missing #
      expect(() => normalizeHex('#12345')).toThrow(BadRequestError); // 5 chars
      expect(() => normalizeHex('#1234567')).toThrow(BadRequestError); // 7 chars
      expect(() => normalizeHex('#ZZZZZZ')).toThrow(BadRequestError); // invalid chars
      // @ts-expect-error testing non-string input
      expect(() => normalizeHex(null)).toThrow(BadRequestError);
    });
  });

  describe('isValidHex', () => {
    it('returns true for valid hex codes and false for invalid', () => {
      expect(isValidHex('#000')).toBe(true);
      expect(isValidHex('#123456')).toBe(true);
      expect(isValidHex('#FFFFFF')).toBe(true);
      expect(isValidHex('red')).toBe(false);
      expect(isValidHex('#GGG')).toBe(false);
    });
  });

  describe('hexToRgb', () => {
    it('converts hex to correct RGB channels', () => {
      expect(hexToRgb('#000000')).toEqual({ r: 0, g: 0, b: 0 });
      expect(hexToRgb('#FFFFFF')).toEqual({ r: 255, g: 255, b: 255 });
      expect(hexToRgb('#FF0000')).toEqual({ r: 255, g: 0, b: 0 });
      expect(hexToRgb('#00FF00')).toEqual({ r: 0, g: 255, b: 0 });
      expect(hexToRgb('#0000FF')).toEqual({ r: 0, g: 0, b: 255 });
    });
  });

  describe('getRelativeLuminance', () => {
    it('returns 0 for pure black and 1 for pure white', () => {
      expect(getRelativeLuminance('#000000')).toBe(0);
      expect(getRelativeLuminance('#FFFFFF')).toBe(1);
    });

    it('calculates expected luminance for standard sRGB primaries', () => {
      // Red channel weight: 0.2126
      expect(Number(getRelativeLuminance('#FF0000').toFixed(4))).toBe(0.2126);
      // Green channel weight: 0.7152
      expect(Number(getRelativeLuminance('#00FF00').toFixed(4))).toBe(0.7152);
      // Blue channel weight: 0.0722
      expect(Number(getRelativeLuminance('#0000FF').toFixed(4))).toBe(0.0722);
    });
  });

  describe('getContrastRatio', () => {
    it('calculates 21:1 for black on white', () => {
      expect(getContrastRatio('#000000', '#FFFFFF')).toBe(21);
      expect(getContrastRatio('#FFFFFF', '#000000')).toBe(21);
    });

    it('calculates 1:1 for identical colors', () => {
      expect(getContrastRatio('#123456', '#123456')).toBe(1);
    });

    it('computes correct ratio for common high-contrast combinations', () => {
      const ratio = getContrastRatio('#09090B', '#FFFFFF');
      expect(ratio).toBeGreaterThan(15);
    });

    it('computes low ratio for poor combinations (white on light yellow)', () => {
      const ratio = getContrastRatio('#FFFFFF', '#FFFF00');
      expect(ratio).toBeLessThan(1.5);
    });
  });

  describe('assertContrast', () => {
    it('passes when contrast meets or exceeds threshold', () => {
      expect(() => assertContrast('#000000', '#FFFFFF', 4.5)).not.toThrow();
      expect(() => assertContrast('#18181B', '#FFFFFF', 3.0)).not.toThrow();
    });

    it('throws BadRequestError when contrast is below threshold', () => {
      expect(() => assertContrast('#FFFFFF', '#FFFFE0', 4.5)).toThrow(BadRequestError);
      expect(() => assertContrast('#888888', '#999999', 4.5)).toThrow(BadRequestError);
    });
  });
});
