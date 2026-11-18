import { describe, it, expect } from 'vitest';
import { normalizeSlug, generateSlug } from '@/modules/auth/slug.js';

describe('Auth Module / Slug Generator', () => {
  describe('normalizeSlug', () => {
    it('normalizes standard English names', () => {
      expect(normalizeSlug('Al-Aseel Cafe')).toBe('al-aseel-cafe');
      expect(normalizeSlug('Starbucks Coffee Company')).toBe('starbucks-coffee-company');
    });

    it('strips special punctuation and symbols while retaining letters and numbers', () => {
      expect(normalizeSlug('Super Cafe & Bakery! @ 2026 #1')).toBe('super-cafe-bakery-2026-1');
      expect(normalizeSlug('Tany (تاني) Loyalty?')).toBe('tany-تاني-loyalty');
    });

    it('collapses multiple hyphens and trims edges', () => {
      expect(normalizeSlug('---Cafe---Boutique---')).toBe('cafe-boutique');
      expect(normalizeSlug('  Space   And   Tabs  ')).toBe('space-and-tabs');
    });

    it('falls back to "shop" for empty, non-string, or symbol-only inputs', () => {
      expect(normalizeSlug('')).toBe('shop');
      expect(normalizeSlug('     ')).toBe('shop');
      expect(normalizeSlug('!@#$%^&*()_+')).toBe('shop');
      // @ts-expect-error test non-string input resilience
      expect(normalizeSlug(null)).toBe('shop');
      // @ts-expect-error test non-string input resilience
      expect(normalizeSlug(undefined)).toBe('shop');
    });

    it('supports Arabic names natively without transliteration loss', () => {
      expect(normalizeSlug('كافيه الأصيل')).toBe('كافيه-الأصيل');
      expect(normalizeSlug('مطعم البرنس')).toBe('مطعم-البرنس');
    });

    it('strips Arabic tashkeel (diacritics)', () => {
      expect(normalizeSlug('قَهْوَةُ الأَصِيلِ')).toBe('قهوة-الأصيل');
    });

    it('normalizes Arabic-Indic numerals (٠-٩) to standard digits (0-9)', () => {
      expect(normalizeSlug('محل رقم ١٢٣')).toBe('محل-رقم-123');
    });
  });

  describe('generateSlug collision handling', () => {
    it('returns base slug directly when no collision occurs', async () => {
      const slug = await generateSlug('Al-Aseel Cafe', async () => false);
      expect(slug).toBe('al-aseel-cafe');
    });

    it('returns base slug when checkExists is omitted', async () => {
      const slug = await generateSlug('Al-Aseel Cafe');
      expect(slug).toBe('al-aseel-cafe');
    });

    it('resolves collision by appending -2 on first clash', async () => {
      const existing = new Set(['al-aseel-cafe']);
      const slug = await generateSlug('Al-Aseel Cafe', async (cand) => existing.has(cand));

      expect(slug).toBe('al-aseel-cafe-2');
    });

    it('increments suffix sequentially (-2, -3) when multiple clashes exist', async () => {
      const existing = new Set(['al-aseel-cafe', 'al-aseel-cafe-2', 'al-aseel-cafe-3']);
      const slug = await generateSlug('Al-Aseel Cafe', async (cand) => existing.has(cand));

      expect(slug).toBe('al-aseel-cafe-4');
    });

    it('falls back to timestamp suffix if all 100 collision attempts are taken', async () => {
      const slug = await generateSlug('busy-shop', async () => true);

      expect(slug.startsWith('busy-shop-')).toBe(true);
      expect(slug).not.toBe('busy-shop');
    });
  });
});
