import { describe, it, expect } from 'vitest';
import {
  rgbToHex,
  mixColors,
  getReadableForeground,
  deriveThemeTokens,
  RADIUS_VALUES,
  FONT_FAMILIES,
} from '@/modules/brand/tokens.js';

describe('brand/tokens', () => {
  describe('rgbToHex', () => {
    it('converts RGB channels to uppercase 6-digit hex string', () => {
      expect(rgbToHex(0, 0, 0)).toBe('#000000');
      expect(rgbToHex(255, 255, 255)).toBe('#FFFFFF');
      expect(rgbToHex(24, 24, 27)).toBe('#18181B');
      expect(rgbToHex(10, 15, 20)).toBe('#0A0F14');
    });

    it('clamps values outside 0-255 range and rounds fractional numbers', () => {
      expect(rgbToHex(-10, 300, 127.6)).toBe('#00FF80');
    });
  });

  describe('mixColors', () => {
    it('returns colorA when weight is 0', () => {
      expect(mixColors('#18181B', '#FFFFFF', 0)).toBe('#18181B');
    });

    it('returns colorB when weight is 1', () => {
      expect(mixColors('#18181B', '#FFFFFF', 1)).toBe('#FFFFFF');
    });

    it('returns exact midpoint when weight is 0.5', () => {
      expect(mixColors('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    });

    it('clamps weights outside [0, 1]', () => {
      expect(mixColors('#000000', '#FFFFFF', -0.5)).toBe('#000000');
      expect(mixColors('#000000', '#FFFFFF', 1.5)).toBe('#FFFFFF');
    });
  });

  describe('getReadableForeground', () => {
    it('returns #FFFFFF for dark backgrounds', () => {
      expect(getReadableForeground('#000000')).toBe('#FFFFFF');
      expect(getReadableForeground('#18181B')).toBe('#FFFFFF');
      expect(getReadableForeground('#0F172A')).toBe('#FFFFFF');
      expect(getReadableForeground('#1E3A8A')).toBe('#FFFFFF');
    });

    it('returns #000000 for light backgrounds', () => {
      expect(getReadableForeground('#FFFFFF')).toBe('#000000');
      expect(getReadableForeground('#F3F4F6')).toBe('#000000');
      expect(getReadableForeground('#FDE047')).toBe('#000000'); // yellow
      expect(getReadableForeground('#F59E0B')).toBe('#000000'); // amber
    });
  });

  describe('deriveThemeTokens', () => {
    it('generates deterministic tokens for fixed inputs', () => {
      const input = {
        primaryColor: '#18181B',
        backgroundColor: '#FFFFFF',
        textColor: '#09090B',
        radius: 'md' as const,
        fontKey: 'cairo' as const,
      };

      const tokens1 = deriveThemeTokens(input);
      const tokens2 = deriveThemeTokens(input);

      expect(tokens1).toEqual(tokens2);
      expect(tokens1.primary).toBe('#18181B');
      expect(tokens1.background).toBe('#FFFFFF');
      expect(tokens1.text).toBe('#09090B');
      expect(tokens1.primaryForeground).toBe('#FFFFFF');
      expect(tokens1.radiusValue).toBe('8px');
      expect(tokens1.fontFamily).toContain('Cairo');
    });

    it('lightens dark primary for hover and active states', () => {
      const tokens = deriveThemeTokens({
        primaryColor: '#000000',
        backgroundColor: '#FFFFFF',
        textColor: '#000000',
        radius: 'none' as const,
        fontKey: 'inter' as const,
      });

      // Hover and active should be lighter than pure black #000000
      expect(tokens.primaryHover).toBe('#1F1F1F');
      expect(tokens.primaryActive).toBe('#333333');
      expect(tokens.primaryForeground).toBe('#FFFFFF');
    });

    it('darkens light primary for hover and active states', () => {
      const tokens = deriveThemeTokens({
        primaryColor: '#F59E0B', // amber-500
        backgroundColor: '#FFFFFF',
        textColor: '#000000',
        radius: 'lg' as const,
        fontKey: 'tajawal' as const,
      });

      // Hover and active should be darker than #F59E0B
      expect(tokens.primaryHover).toBe('#D88B0A');
      expect(tokens.primaryActive).toBe('#C47E09');
      expect(tokens.primaryForeground).toBe('#000000');
    });

    it('derives soft tint blended with background', () => {
      const tokens = deriveThemeTokens({
        primaryColor: '#0284C7', // sky-600
        backgroundColor: '#FFFFFF',
        textColor: '#0F172A',
        radius: 'sm' as const,
        fontKey: 'almarai' as const,
      });

      // 12% sky-600 on 88% white
      expect(tokens.primarySoft).toBe('#E1F0F8');
      // When primary on primarySoft is below 4.5:1, falls back to text color for guaranteed legibility
      expect(tokens.primarySoftForeground).toBe('#0F172A');
    });

    it('handles secondary and accent colors when provided', () => {
      const tokens = deriveThemeTokens({
        primaryColor: '#18181B',
        secondaryColor: '#64748B',
        accentColor: '#3B82F6',
        backgroundColor: '#FFFFFF',
        textColor: '#09090B',
        radius: 'full' as const,
        fontKey: 'system' as const,
      });

      expect(tokens.secondary).toBe('#64748B');
      expect(tokens.secondaryHover).toBeDefined();
      expect(tokens.secondaryActive).toBeDefined();
      expect(tokens.secondaryForeground).toBe('#FFFFFF');
      expect(tokens.secondarySoft).toBe('#ECEEF1');

      expect(tokens.accent).toBe('#3B82F6');
      expect(tokens.accentHover).toBeDefined();
      expect(tokens.accentActive).toBeDefined();
      expect(tokens.accentForeground).toBe('#000000'); // 5.63:1 contrast vs 3.73:1 for white
      expect(tokens.accentSoft).toBe('#E7F0FE');

      expect(tokens.radiusValue).toBe('9999px');
      expect(tokens.fontFamily).toContain('system-ui');
    });

    it('maps all radius values correctly', () => {
      expect(RADIUS_VALUES.none).toBe('0px');
      expect(RADIUS_VALUES.sm).toBe('4px');
      expect(RADIUS_VALUES.md).toBe('8px');
      expect(RADIUS_VALUES.lg).toBe('12px');
      expect(RADIUS_VALUES.full).toBe('9999px');
    });

    it('maps all font keys correctly', () => {
      expect(FONT_FAMILIES.cairo).toContain('Cairo');
      expect(FONT_FAMILIES.alexandria).toContain('Alexandria');
      expect(FONT_FAMILIES.tajawal).toContain('Tajawal');
      expect(FONT_FAMILIES.almarai).toContain('Almarai');
      expect(FONT_FAMILIES.noto_sans_arabic).toContain('Noto Sans Arabic');
      expect(FONT_FAMILIES.inter).toContain('Inter');
      expect(FONT_FAMILIES.system).toContain('system-ui');
    });
  });
});
