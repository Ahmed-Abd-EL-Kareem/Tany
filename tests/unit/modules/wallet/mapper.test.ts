import { describe, it, expect } from 'vitest';
import {
  mapProgramAndBrandToWalletClass,
  formatGoogleClassId,
  sanitizeIdentifier,
} from '@/modules/wallet/mapper.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';

describe('Wallet Mapper', () => {
  const sampleProgram: Program = {
    id: 'prog-uuid-1234',
    businessId: 'biz-1',
    name: 'Specialty Coffee Rewards',
    slug: 'specialty-coffee',
    type: 'stamps',
    stampsRequired: 8,
    rewardText: 'Free V60 Brew',
    status: 'active',
    design: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const sampleBrand: BusinessBrand = {
    id: 'brand-1',
    businessId: 'biz-1',
    primaryColor: '#2563EB',
    secondaryColor: '#1E40AF',
    accentColor: '#3B82F6',
    backgroundColor: '#0F172A',
    textColor: '#F8FAFC',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: 'https://cdn.example.com/logo.png',
    logoDarkUrl: null,
    faviconUrl: null,
    themeTokens: {},
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe('formatGoogleClassId and sanitizeIdentifier', () => {
    it('formats Google class ID using issuerId and classPrefix with hyphens converted to underscores', () => {
      const classId = formatGoogleClassId('3388000000023247971', 'tany_dev', 'prog-uuid-1234');
      expect(classId).toBe('3388000000023247971.tany_dev_prog_uuid_1234');
    });

    it('sanitizes unsupported characters into underscores', () => {
      expect(sanitizeIdentifier('my prefix!@#$')).toBe('my_prefix____');
    });
  });

  describe('mapProgramAndBrandToWalletClass', () => {
    it('maps program name and brand primary color + logoUrl to WalletClassPayload', () => {
      const payload = mapProgramAndBrandToWalletClass({
        program: sampleProgram,
        brand: sampleBrand,
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.id).toBe('3388000000023247971.tany_dev_prog_uuid_1234');
      expect(payload.programName).toBe('Specialty Coffee Rewards');
      expect(payload.issuerName).toBe('Specialty Coffee Rewards');
      expect(payload.hexBackgroundColor).toBe('#2563EB');
      expect(payload.logoUrl).toBe('https://cdn.example.com/logo.png');
      expect(payload.reviewStatus).toBe('UNDER_REVIEW');
    });

    it('gives program.design.primaryColor priority over brand.primaryColor', () => {
      const customProgram: Program = {
        ...sampleProgram,
        design: {
          primaryColor: '#10B981',
        },
      };

      const payload = mapProgramAndBrandToWalletClass({
        program: customProgram,
        brand: sampleBrand,
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.hexBackgroundColor).toBe('#10B981');
    });

    it('falls back to brand.backgroundColor if primaryColor is invalid', () => {
      const fallbackBrand: BusinessBrand = {
        ...sampleBrand,
        primaryColor: 'invalid-color',
        backgroundColor: '#0F172A',
      };

      const payload = mapProgramAndBrandToWalletClass({
        program: sampleProgram,
        brand: fallbackBrand,
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.hexBackgroundColor).toBe('#0F172A');
    });

    it('falls back to default slate (#1E293B) and undefined logoUrl when brand is null', () => {
      const payload = mapProgramAndBrandToWalletClass({
        program: sampleProgram,
        brand: null,
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.hexBackgroundColor).toBe('#1E293B');
      expect(payload.logoUrl).toBeUndefined();
    });

    it('expands 3-digit shorthand hex colors to 6-digit hex colors', () => {
      const shortColorProgram: Program = {
        ...sampleProgram,
        design: {
          primaryColor: '#fff',
        },
      };

      const payload = mapProgramAndBrandToWalletClass({
        program: shortColorProgram,
        brand: null,
        issuerId: '3388000000023247971',
        classPrefix: 'tany_dev',
      });

      expect(payload.hexBackgroundColor).toBe('#ffffff');
    });
  });
});
