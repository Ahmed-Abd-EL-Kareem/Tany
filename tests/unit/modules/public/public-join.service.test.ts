import { describe, it, expect, vi } from 'vitest';
import { PublicJoinService } from '@/modules/public/service.js';
import { NotFoundError, BadRequestError } from '@/platform/errors.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { Customer } from '@/db/schema/customers.js';
import type { Card } from '@/db/schema/cards.js';
import type { ProgramsRepository } from '@/modules/programs/index.js';
import type { BusinessRepository } from '@/modules/business/index.js';
import type { BrandService, ThemeTokens } from '@/modules/brand/index.js';
import type { CustomersService } from '@/modules/customers/index.js';
import type { CardsService } from '@/modules/cards/index.js';

describe('PublicJoinService', () => {
  const createMockBusinessRepo = (): BusinessRepository =>
    ({
      findById: vi.fn().mockResolvedValue({ id: 'biz_cafe_1', status: 'active' }),
    }) as unknown as BusinessRepository;
  const mockPublishedProgram: Program = {
    id: 'prg_pub_1',
    businessId: 'biz_cafe_1',
    name: 'برنامج قهوة الصباح',
    slug: 'morning-coffee',
    type: 'stamps',
    stampsRequired: 10,
    rewardText: 'مشروب مجاني',
    status: 'published',
    design: { primaryColor: '#3B82F6', icon: 'coffee' },
    createdAt: new Date('2026-11-19T00:00:00.000Z'),
    updatedAt: new Date('2026-11-19T00:00:00.000Z'),
  };

  const mockDraftProgram: Program = {
    ...mockPublishedProgram,
    id: 'prg_draft_1',
    status: 'draft',
  };

  const mockArchivedProgram: Program = {
    ...mockPublishedProgram,
    id: 'prg_arc_1',
    status: 'archived',
  };

  const mockBrand: BusinessBrand = {
    id: 'brd_1',
    businessId: 'biz_cafe_1',
    primaryColor: '#18181B',
    secondaryColor: '#71717A',
    accentColor: '#0284C7',
    backgroundColor: '#FFFFFF',
    textColor: '#09090B',
    radius: 'md',
    fontKey: 'cairo',
    logoUrl: 'https://res.cloudinary.com/demo/logo.png',
    logoDarkUrl: null,
    faviconUrl: null,
    themeTokens: {} as unknown as ThemeTokens,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockCustomer: Customer = {
    id: 'cst_1',
    businessId: 'biz_cafe_1',
    name: 'أحمد محمود',
    phone: '+201012345678',
    notes: null,
    marketingConsent: true,
    consentAt: new Date(),
    consentSource: 'public_join',
    privacyPolicyVersion: '2026-11-v1',
    consentTextVersion: '2026-11-v1',
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockCard: Card = {
    id: 'crd_1',
    businessId: 'biz_cafe_1',
    programId: 'prg_pub_1',
    customerId: 'cst_1',
    publicId: 'crd_pub_random_123',
    cardTokenHash: 'hash_abc_123',
    stamps: 0,
    rewardsAvailable: 0,
    lastVisitAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe('getProgramJoinInfo', () => {
    it('returns published program and brand for join page', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
        businessRepository: createMockBusinessRepo(),
        brandService: mockBrandService,
        defaultPrivacyPolicyVersion: '2026-11-v1',
        defaultConsentTextVersion: '2026-11-v1',
      });

      const result = await service.getProgramJoinInfo('morning-coffee');

      expect(mockProgramsRepo.findBySlug).toHaveBeenCalledWith('morning-coffee');
      expect(mockBrandService.getBrand).toHaveBeenCalledWith('biz_cafe_1');
      expect(result.program.id).toBe('prg_pub_1');
      expect(result.brand.businessId).toBe('biz_cafe_1');
      expect(result.policy).toEqual({
        privacyPolicyVersion: '2026-11-v1',
        consentTextVersion: '2026-11-v1',
      });
    });

    it('throws NotFoundError if program slug does not exist', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(null),
      } as unknown as ProgramsRepository;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
      });

      await expect(service.getProgramJoinInfo('unknown-slug')).rejects.toThrow(NotFoundError);
    });

    it('throws BadRequestError if program is draft', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockDraftProgram),
      } as unknown as ProgramsRepository;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
      });

      await expect(service.getProgramJoinInfo('draft-slug')).rejects.toThrow(BadRequestError);
    });

    it('throws BadRequestError if program is archived', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockArchivedProgram),
      } as unknown as ProgramsRepository;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
      });

      await expect(service.getProgramJoinInfo('archived-slug')).rejects.toThrow(BadRequestError);
    });
  });

  describe('joinProgram', () => {
    it('successfully enrolls new customer and issues a card', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerByPhone: vi.fn().mockResolvedValue(null),
        findOrCreateCustomer: vi.fn().mockResolvedValue({ customer: mockCustomer, isNew: true }),
      } as unknown as CustomersService;

      const mockCardsService = {
        issueOrGetCard: vi.fn().mockResolvedValue({ card: mockCard, isNew: true }),
      } as unknown as CardsService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        cardsService: mockCardsService,
        brandService: mockBrandService,
      });

      const result = await service.joinProgram('morning-coffee', {
        name: 'أحمد محمود',
        phone: '01012345678',
        marketingConsent: true,
      });

      expect(mockCustomersService.findOrCreateCustomer).toHaveBeenCalledWith({
        businessId: 'biz_cafe_1',
        name: 'أحمد محمود',
        phone: '+201012345678',
        marketingConsent: true,
      });
      expect(mockCardsService.issueOrGetCard).toHaveBeenCalledWith({
        businessId: 'biz_cafe_1',
        programId: 'prg_pub_1',
        customerId: 'cst_1',
      });
      expect(result.card.publicId).toBe('crd_pub_random_123');
      expect(result.customer.phone).toBe('+201012345678');
      expect(result.isNewCard).toBe(true);
    });

    it('rejects unverified rejoin for existing customer without disclosing card or mutating consent (SEC-02)', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerByPhone: vi.fn().mockResolvedValue(mockCustomer),
        findOrCreateCustomer: vi.fn(),
      } as unknown as CustomersService;

      const mockCardsService = {
        issueOrGetCard: vi.fn(),
      } as unknown as CardsService;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        cardsService: mockCardsService,
        phoneOtpEnabled: false,
      });

      await expect(
        service.joinProgram('morning-coffee', {
          name: 'Attacker',
          phone: '+20 10 1234 5678',
          marketingConsent: false,
        }),
      ).rejects.toThrow(BadRequestError);

      expect(mockCustomersService.findOrCreateCustomer).not.toHaveBeenCalled();
      expect(mockCardsService.issueOrGetCard).not.toHaveBeenCalled();
    });

    it('returns existing card when existing customer rejoins with verified phone ownership (SEC-02)', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerByPhone: vi.fn().mockResolvedValue(mockCustomer),
        findOrCreateCustomer: vi.fn().mockResolvedValue({ customer: mockCustomer, isNew: false }),
      } as unknown as CustomersService;

      const mockCardsService = {
        issueOrGetCard: vi.fn().mockResolvedValue({ card: mockCard, isNew: false }),
      } as unknown as CardsService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const mockOtpService = {
        consumeVerification: vi.fn().mockResolvedValue(true),
      };

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        cardsService: mockCardsService,
        brandService: mockBrandService,
        otpService: mockOtpService as unknown as PublicJoinService['otpService'],
        phoneOtpEnabled: false,
      });

      const result = await service.joinProgram('morning-coffee', {
        name: 'أحمد محمود',
        phone: '+20 10 1234 5678', // Formatted
        marketingConsent: false,
        verificationToken: 'valid_verified_token',
      });

      expect(mockOtpService.consumeVerification).toHaveBeenCalledWith(
        '+201012345678',
        'join',
        'valid_verified_token',
      );
      expect(result.isNewCard).toBe(false);
      expect(result.card.publicId).toBe('crd_pub_random_123');
    });

    it('consumes verification token immediately when otpCode is submitted directly to joinProgram (SEC-02)', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerByPhone: vi.fn().mockResolvedValue(mockCustomer),
        findOrCreateCustomer: vi.fn().mockResolvedValue({ customer: mockCustomer, isNew: false }),
      } as unknown as CustomersService;

      const mockCardsService = {
        issueOrGetCard: vi.fn().mockResolvedValue({ card: mockCard, isNew: false }),
      } as unknown as CardsService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const mockOtpService = {
        verifyOtp: vi.fn().mockResolvedValue({
          valid: true,
          verificationToken: 'tok_direct_otp_123',
          phone: '+201012345678',
        }),
        consumeVerification: vi.fn().mockResolvedValue(true),
      };

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        cardsService: mockCardsService,
        brandService: mockBrandService,
        otpService: mockOtpService as unknown as PublicJoinService['otpService'],
        phoneOtpEnabled: true,
      });

      const result = await service.joinProgram('morning-coffee', {
        name: 'أحمد محمود',
        phone: '01012345678',
        marketingConsent: true,
        otpCode: '123456',
      });

      expect(mockOtpService.verifyOtp).toHaveBeenCalledWith('+201012345678', '123456', 'join');
      expect(mockOtpService.consumeVerification).toHaveBeenCalledWith(
        '+201012345678',
        'join',
        'tok_direct_otp_123',
      );
      expect(result.isNewCard).toBe(false);
    });

    it('throws BadRequestError when honeypot field is filled by bot', async () => {
      const service = new PublicJoinService();

      await expect(
        service.joinProgram('morning-coffee', {
          name: 'Spam Bot',
          phone: '01012345678',
          website: 'http://spambot.com',
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it('rejects joining an unpublished or archived program', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockDraftProgram),
      } as unknown as ProgramsRepository;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
      });

      await expect(
        service.joinProgram('morning-coffee', {
          name: 'Customer',
          phone: '01012345678',
        }),
      ).rejects.toThrow(BadRequestError);
    });
  });

  describe('getPublicCard', () => {
    it('returns sanitized public card result with program, brand, and customer name', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockProgramsRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerById: vi.fn().mockResolvedValue(mockCustomer),
      } as unknown as CustomersService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        programsRepository: mockProgramsRepo,
        customersService: mockCustomersService,
        brandService: mockBrandService,
      });

      const result = await service.getPublicCard('crd_pub_random_123');

      expect(mockCardsService.getCardByPublicId).toHaveBeenCalledWith('crd_pub_random_123');
      expect(mockProgramsRepo.findById).toHaveBeenCalledWith('biz_cafe_1', 'prg_pub_1');
      expect(mockCustomersService.getCustomerById).toHaveBeenCalledWith('biz_cafe_1', 'cst_1');
      expect(mockBrandService.getBrand).toHaveBeenCalledWith('biz_cafe_1');

      expect(result.card.publicId).toBe('crd_pub_random_123');
      expect(result.card.stamps).toBe(0);
      expect(result.card.rewardsAvailable).toBe(0);
      expect(result.program.name).toBe('برنامج قهوة الصباح');
      expect(result.customer.name).toBe('أحمد محمود');
      expect(result.brand.primaryColor).toBe('#18181B');
    });

    it('throws NotFoundError if card is not found', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(null),
      } as unknown as CardsService;

      const service = new PublicJoinService({
        cardsService: mockCardsService,
      });

      await expect(service.getPublicCard('crd_unknown')).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError if program associated with card is missing', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockProgramsRepo = {
        findById: vi.fn().mockResolvedValue(null),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerById: vi.fn().mockResolvedValue(mockCustomer),
      } as unknown as CustomersService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        programsRepository: mockProgramsRepo,
        customersService: mockCustomersService,
        brandService: mockBrandService,
      });

      await expect(service.getPublicCard('crd_pub_random_123')).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError if customer associated with card is missing', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockProgramsRepo = {
        findById: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerById: vi.fn().mockResolvedValue(null),
      } as unknown as CustomersService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        programsRepository: mockProgramsRepo,
        customersService: mockCustomersService,
        brandService: mockBrandService,
      });

      await expect(service.getPublicCard('crd_pub_random_123')).rejects.toThrow(NotFoundError);
    });
  });

  describe('joinProgram & updateCardConsent policy versioning (Step 9.2)', () => {
    it('forwards privacyPolicyVersion and consentTextVersion on public join', async () => {
      const mockProgramsRepo = {
        findBySlug: vi.fn().mockResolvedValue(mockPublishedProgram),
      } as unknown as ProgramsRepository;

      const mockCustomersService = {
        getCustomerByPhone: vi.fn().mockResolvedValue(null),
        findOrCreateCustomer: vi.fn().mockResolvedValue({ customer: mockCustomer, isNew: true }),
      } as unknown as CustomersService;

      const mockCardsService = {
        issueOrGetCard: vi
          .fn()
          .mockResolvedValue({ card: mockCard, isNew: true, plainToken: 'tok' }),
      } as unknown as CardsService;

      const mockBrandService = {
        getBrand: vi.fn().mockResolvedValue(mockBrand),
      } as unknown as BrandService;

      const service = new PublicJoinService({
        programsRepository: mockProgramsRepo,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        cardsService: mockCardsService,
        brandService: mockBrandService,
        phoneOtpEnabled: false,
      });

      await service.joinProgram(
        'morning-coffee',
        {
          name: 'أحمد محمود',
          phone: '01012345678',
          marketingConsent: true,
          privacyPolicyVersion: '2026-11-v2',
          consentTextVersion: '2026-11-v2',
        },
        { ipAddress: '197.1.2.3', userAgent: 'Mozilla/5.0' },
      );

      expect(mockCustomersService.findOrCreateCustomer).toHaveBeenCalledWith({
        businessId: 'biz_cafe_1',
        name: 'أحمد محمود',
        phone: '+201012345678',
        marketingConsent: true,
        privacyPolicyVersion: '2026-11-v2',
        consentTextVersion: '2026-11-v2',
        ipAddress: '197.1.2.3',
        userAgent: 'Mozilla/5.0',
      });
    });

    it('forwards and returns privacyPolicyVersion and consentTextVersion on updateCardConsent', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockCustomersService = {
        updateConsent: vi.fn().mockResolvedValue({
          ...mockCustomer,
          marketingConsent: false,
          privacyPolicyVersion: '2026-12-v3',
          consentTextVersion: '2026-12-v3',
        }),
      } as unknown as CustomersService;

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
      });

      const res = await service.updateCardConsent('crd_pub_random_123', {
        marketingConsent: false,
        source: 'card_page',
        privacyPolicyVersion: '2026-12-v3',
        consentTextVersion: '2026-12-v3',
      });

      expect(mockCustomersService.updateConsent).toHaveBeenCalledWith('biz_cafe_1', 'cst_1', {
        marketingConsent: false,
        source: 'card_page',
        privacyPolicyVersion: '2026-12-v3',
        consentTextVersion: '2026-12-v3',
        ipAddress: undefined,
        userAgent: undefined,
      });
      expect(res.privacyPolicyVersion).toBe('2026-12-v3');
      expect(res.consentTextVersion).toBe('2026-12-v3');
    });

    it('rejects public re-opt-in (marketingConsent: true) without OTP proof (SEC-04)', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockCustomersService = {
        getCustomerById: vi.fn().mockResolvedValue(mockCustomer),
        updateConsent: vi.fn(),
      } as unknown as CustomersService;

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
      });

      await expect(
        service.updateCardConsent('crd_pub_random_123', {
          marketingConsent: true,
        }),
      ).rejects.toThrow(BadRequestError);

      expect(mockCustomersService.updateConsent).not.toHaveBeenCalled();
    });

    it('allows public re-opt-in with valid consent verificationToken and consumes token (SEC-04)', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockCustomersService = {
        getCustomerById: vi.fn().mockResolvedValue(mockCustomer),
        updateConsent: vi.fn().mockResolvedValue({
          ...mockCustomer,
          marketingConsent: true,
        }),
      } as unknown as CustomersService;

      const mockOtpService = {
        consumeVerification: vi.fn().mockResolvedValue(true),
      };

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        otpService: mockOtpService as unknown as PublicJoinService['otpService'],
      });

      const res = await service.updateCardConsent('crd_pub_random_123', {
        marketingConsent: true,
        verificationToken: 'tok_consent_valid',
      });

      expect(mockOtpService.consumeVerification).toHaveBeenCalledWith(
        mockCustomer.phone,
        'consent',
        'tok_consent_valid',
      );
      expect(mockCustomersService.updateConsent).toHaveBeenCalled();
      expect(res.marketingConsent).toBe(true);
    });

    it('allows public re-opt-in with direct otpCode for purpose consent and consumes token (SEC-04)', async () => {
      const mockCardsService = {
        getCardByPublicId: vi.fn().mockResolvedValue(mockCard),
      } as unknown as CardsService;

      const mockCustomersService = {
        getCustomerById: vi.fn().mockResolvedValue(mockCustomer),
        updateConsent: vi.fn().mockResolvedValue({
          ...mockCustomer,
          marketingConsent: true,
        }),
      } as unknown as CustomersService;

      const mockOtpService = {
        verifyOtp: vi.fn().mockResolvedValue({
          valid: true,
          verificationToken: 'tok_consent_from_code',
          phone: mockCustomer.phone,
        }),
        consumeVerification: vi.fn().mockResolvedValue(true),
      };

      const service = new PublicJoinService({
        cardsService: mockCardsService,
        businessRepository: createMockBusinessRepo(),
        customersService: mockCustomersService,
        otpService: mockOtpService as unknown as PublicJoinService['otpService'],
      });

      const res = await service.updateCardConsent('crd_pub_random_123', {
        marketingConsent: true,
        otpCode: '654321',
      });

      expect(mockOtpService.verifyOtp).toHaveBeenCalledWith(
        mockCustomer.phone,
        '654321',
        'consent',
      );
      expect(mockOtpService.consumeVerification).toHaveBeenCalledWith(
        mockCustomer.phone,
        'consent',
        'tok_consent_from_code',
      );
      expect(res.marketingConsent).toBe(true);
    });
  });
});
