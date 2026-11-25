import { describe, it, expect } from 'vitest';
import { sanitizeCsvCell, generateCustomersCsv } from '@/modules/customers/csv.js';
import type { Customer } from '@/db/schema/customers.js';

describe('Customers CSV Export & Sanitization', () => {
  describe('sanitizeCsvCell', () => {
    it('returns empty string for null or undefined', () => {
      expect(sanitizeCsvCell(null)).toBe('');
      expect(sanitizeCsvCell(undefined)).toBe('');
    });

    it('returns simple strings as-is', () => {
      expect(sanitizeCsvCell('Ahmed Mahmoud')).toBe('Ahmed Mahmoud');
      expect(sanitizeCsvCell('01012345678')).toBe('01012345678');
    });

    it('wraps strings with commas in double quotes', () => {
      expect(sanitizeCsvCell('Cairo, Egypt')).toBe('"Cairo, Egypt"');
    });

    it('escapes internal double quotes by doubling them', () => {
      expect(sanitizeCsvCell('He said "hello"')).toBe('"He said ""hello"""');
    });

    it('wraps strings with newlines in double quotes', () => {
      expect(sanitizeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    });

    it('mitigates CSV formula injection by prefixing formula trigger characters with an apostrophe', () => {
      expect(sanitizeCsvCell('=1+1')).toBe("'=1+1");
      expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
      expect(sanitizeCsvCell('-5+2')).toBe("'-5+2");
      expect(sanitizeCsvCell('@SUM(A1:A10)')).toBe("'@SUM(A1:A10)");
      expect(sanitizeCsvCell('\tTabStart')).toBe("'\tTabStart");
      expect(sanitizeCsvCell('\rCarriageStart')).toBe('"\'\rCarriageStart"');
    });

    it('mitigates CSV formula injection even when cell also contains commas or quotes', () => {
      expect(sanitizeCsvCell('=SUM(A1, B1)')).toBe('"\'=SUM(A1, B1)"');
    });
  });

  describe('generateCustomersCsv', () => {
    const mockCustomer1: Customer = {
      id: 'cst_1',
      businessId: 'biz_1',
      name: 'Ahmed Mahmoud',
      phone: '+201012345678',
      notes: 'VIP customer, prefers oat milk',
      marketingConsent: true,
      consentAt: new Date('2026-11-19T10:00:00.000Z'),
      consentSource: 'public_join',
      privacyPolicyVersion: null,
      consentTextVersion: null,
      deletedAt: null,
      createdAt: new Date('2026-11-19T09:00:00.000Z'),
      updatedAt: new Date('2026-11-19T09:00:00.000Z'),
    };

    const mockCustomer2: Customer = {
      id: 'cst_2',
      businessId: 'biz_1',
      name: '=DANGEROUS_FORMULA()',
      phone: '+201198765432',
      notes: null,
      marketingConsent: false,
      consentAt: null,
      consentSource: 'public_join',
      privacyPolicyVersion: null,
      consentTextVersion: null,
      deletedAt: null,
      createdAt: new Date('2026-11-19T08:00:00.000Z'),
      updatedAt: new Date('2026-11-19T08:00:00.000Z'),
    };

    it('generates proper CSV headers and rows with RFC 4180 escaping and formula sanitization', () => {
      const csv = generateCustomersCsv([mockCustomer1, mockCustomer2]);
      const lines = csv.trim().split('\r\n');

      expect(lines).toHaveLength(3);
      expect(lines[0]).toBe('ID,Name,Phone,Notes,Marketing Consent,Consent Date,Created At');

      // Row 1
      expect(lines[1]).toContain('cst_1');
      expect(lines[1]).toContain('Ahmed Mahmoud');
      expect(lines[1]).toContain('+201012345678');
      expect(lines[1]).toContain('"VIP customer, prefers oat milk"');
      expect(lines[1]).toContain('true');
      expect(lines[1]).toContain('2026-11-19T10:00:00.000Z');

      // Row 2: Formula injection escaped
      expect(lines[2]).toContain('cst_2');
      expect(lines[2]).toContain("'=DANGEROUS_FORMULA()");
      expect(lines[2]).toContain('false');
    });

    it('returns only the header row when customers array is empty', () => {
      const csv = generateCustomersCsv([]);
      expect(csv.trim()).toBe('ID,Name,Phone,Notes,Marketing Consent,Consent Date,Created At');
    });
  });
});
