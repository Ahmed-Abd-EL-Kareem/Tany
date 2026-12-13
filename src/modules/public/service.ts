import { NotFoundError, BadRequestError, BusinessSuspendedError } from '@/platform/errors.js';
import { normalizeEgyptianPhone } from '@/platform/phone.js';
import { programsRepository, type ProgramsRepository } from '@/modules/programs/index.js';
import { brandService as defaultBrandService, type BrandService } from '@/modules/brand/index.js';
import {
  businessRepository as defaultBusinessRepository,
  type BusinessRepository,
} from '@/modules/business/index.js';
import {
  customersService as defaultCustomersService,
  type CustomersService,
} from '@/modules/customers/index.js';
import { cardsService as defaultCardsService, type CardsService } from '@/modules/cards/index.js';
import { otpService as defaultOtpService, type OtpService } from '@/modules/messaging/index.js';
import { config } from '@/config/env.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { PublicJoinBody, RequestOtpBody, VerifyOtpBody } from './schemas.js';

export interface PublicJoinResult {
  card: {
    publicId: string;
    stamps: number;
    rewardsAvailable: number;
  };
  customer: {
    id: string;
    name: string;
    phone: string;
  };
  program: Program;
  brand: BusinessBrand;
  isNewCard: boolean;
}

export interface PublicCardResult {
  card: {
    publicId: string;
    stamps: number;
    rewardsAvailable: number;
    lastVisitAt: Date | null;
  };
  program: {
    name: string;
    slug: string;
    type: string;
    stampsRequired: number;
    rewardText: string;
    design: unknown;
    status: string;
  };
  brand: BusinessBrand;
  customer: {
    name: string;
  };
}

export interface PublicJoinServiceDependencies {
  programsRepository?: ProgramsRepository;
  brandService?: BrandService;
  customersService?: CustomersService;
  cardsService?: CardsService;
  businessRepository?: BusinessRepository;
  otpService?: OtpService;
  phoneOtpEnabled?: boolean;
  defaultPrivacyPolicyVersion?: string;
  defaultConsentTextVersion?: string;
}

export class PublicJoinService {
  private programsRepository: ProgramsRepository;
  private brandService: BrandService;
  private customersService: CustomersService;
  private cardsService: CardsService;
  private businessRepository: BusinessRepository;
  private otpService: OtpService;
  private phoneOtpEnabled?: boolean;
  private defaultPrivacyPolicyVersion: string;
  private defaultConsentTextVersion: string;

  constructor(deps: PublicJoinServiceDependencies = {}) {
    this.programsRepository = deps.programsRepository ?? programsRepository;
    this.brandService = deps.brandService ?? defaultBrandService;
    this.customersService = deps.customersService ?? defaultCustomersService;
    this.cardsService = deps.cardsService ?? defaultCardsService;
    this.businessRepository = deps.businessRepository ?? defaultBusinessRepository;
    this.otpService = deps.otpService ?? defaultOtpService;
    this.phoneOtpEnabled = deps.phoneOtpEnabled;
    this.defaultPrivacyPolicyVersion =
      deps.defaultPrivacyPolicyVersion ?? config.PRIVACY_POLICY_VERSION;
    this.defaultConsentTextVersion = deps.defaultConsentTextVersion ?? config.CONSENT_TEXT_VERSION;
  }

  async getProgramJoinInfo(programSlug: string): Promise<{
    program: Program;
    brand: BusinessBrand;
    policy: {
      privacyPolicyVersion: string;
      consentTextVersion: string;
    };
  }> {
    const program = await this.programsRepository.findBySlug(programSlug);

    if (!program) {
      throw new NotFoundError('Program not found');
    }

    if (program.status !== 'published') {
      throw new BadRequestError('Program is not published and cannot be joined');
    }

    const business = await this.businessRepository.findById(program.businessId);
    if (business && business.status === 'suspended') {
      throw new BusinessSuspendedError();
    }

    const brand = await this.brandService.getBrand(program.businessId);

    return {
      program,
      brand,
      policy: {
        privacyPolicyVersion: this.defaultPrivacyPolicyVersion,
        consentTextVersion: this.defaultConsentTextVersion,
      },
    };
  }

  async joinProgram(
    programSlug: string,
    input: PublicJoinBody,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ): Promise<PublicJoinResult> {
    // 1. Honeypot bot protection
    if (input.website && input.website.trim().length > 0) {
      throw new BadRequestError('Bot submission detected');
    }

    // 2. Resolve program
    const program = await this.programsRepository.findBySlug(programSlug);
    if (!program) {
      throw new NotFoundError('Program not found');
    }

    if (program.status !== 'published') {
      throw new BadRequestError('Program is not published and cannot be joined');
    }

    const business = await this.businessRepository.findById(program.businessId);
    if (business && business.status === 'suspended') {
      throw new BusinessSuspendedError();
    }

    // 3. Normalize Egyptian phone number
    const normalizedPhone = normalizeEgyptianPhone(input.phone);

    // Phone OTP Verification (required globally when PHONE_OTP_ENABLED=true, and always required to claim an existing customer/card)
    const isOtpRequired =
      this.phoneOtpEnabled !== undefined ? this.phoneOtpEnabled : config.PHONE_OTP_ENABLED;
    let isVerified = false;

    if (input.verificationToken) {
      isVerified = await this.otpService.consumeVerification(
        normalizedPhone,
        'join',
        input.verificationToken,
      );
    } else if (input.otpCode) {
      const result = await this.otpService.verifyOtp(normalizedPhone, input.otpCode, 'join');
      isVerified = result.valid;
      if (result.valid && typeof this.otpService.consumeVerification === 'function') {
        await this.otpService.consumeVerification(
          normalizedPhone,
          'join',
          result.verificationToken,
        );
      }
    }

    if (isOtpRequired && !isVerified) {
      throw new BadRequestError(
        'Phone verification is required. Please verify your phone number via OTP.',
      );
    }

    // SEC-02: Never disclose or mutate an existing customer/card without verified phone ownership
    if (!isVerified && typeof this.customersService.getCustomerByPhone === 'function') {
      const existingCustomer = await this.customersService.getCustomerByPhone(
        program.businessId,
        normalizedPhone,
      );
      if (existingCustomer && !existingCustomer.deletedAt) {
        throw new BadRequestError(
          'Phone verification is required to access or update an existing loyalty account.',
        );
      }
    }

    // 4. Find or create customer record (deduplicated by business + phone)
    const { customer } = await this.customersService.findOrCreateCustomer({
      businessId: program.businessId,
      name: input.name,
      phone: normalizedPhone,
      marketingConsent: input.marketingConsent,
      privacyPolicyVersion: input.privacyPolicyVersion,
      consentTextVersion: input.consentTextVersion,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    // 5. Issue or retrieve existing card
    const { card, isNew } = await this.cardsService.issueOrGetCard({
      businessId: program.businessId,
      programId: program.id,
      customerId: customer.id,
    });

    if (!isNew && !isVerified) {
      throw new BadRequestError(
        'Phone verification is required to access or update an existing loyalty account.',
      );
    }

    // 6. Fetch shop brand details
    const brand = await this.brandService.getBrand(program.businessId);

    return {
      card: {
        publicId: card.publicId,
        stamps: card.stamps,
        rewardsAvailable: card.rewardsAvailable,
      },
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
      },
      program,
      brand,
      isNewCard: isNew,
    };
  }

  async getPublicCard(publicId: string): Promise<PublicCardResult> {
    const card = await this.cardsService.getCardByPublicId(publicId);
    if (!card) {
      throw new NotFoundError('Card not found');
    }

    const business = await this.businessRepository.findById(card.businessId);
    if (business && business.status === 'suspended') {
      throw new BusinessSuspendedError();
    }

    const [program, customer, brand] = await Promise.all([
      this.programsRepository.findById(card.businessId, card.programId),
      this.customersService.getCustomerById(card.businessId, card.customerId),
      this.brandService.getBrand(card.businessId),
    ]);

    if (!program) {
      throw new NotFoundError('Program not found');
    }

    if (!customer || customer.deletedAt) {
      throw new NotFoundError('Customer not found');
    }

    return {
      card: {
        publicId: card.publicId,
        stamps: card.stamps,
        rewardsAvailable: card.rewardsAvailable,
        lastVisitAt: card.lastVisitAt,
      },
      program: {
        name: program.name,
        slug: program.slug,
        type: program.type,
        stampsRequired: program.stampsRequired,
        rewardText: program.rewardText,
        design: program.design,
        status: program.status,
      },
      brand,
      customer: {
        name: customer.name,
      },
    };
  }

  async updateCardConsent(
    publicId: string,
    input: {
      marketingConsent: boolean;
      source?: string;
      privacyPolicyVersion?: string;
      consentTextVersion?: string;
      otpCode?: string;
      verificationToken?: string;
      ipAddress?: string;
      userAgent?: string;
    },
  ): Promise<{
    success: boolean;
    marketingConsent: boolean;
    consentAt: Date | null;
    privacyPolicyVersion: string | null;
    consentTextVersion: string | null;
  }> {
    const card = await this.cardsService.getCardByPublicId(publicId);
    if (!card) {
      throw new NotFoundError('Card not found');
    }

    const business = await this.businessRepository.findById(card.businessId);
    if (business && business.status === 'suspended') {
      throw new BusinessSuspendedError();
    }

    // SEC-04: Opting in (marketingConsent: true) via public link requires OTP proof of phone ownership.
    // Opting out (marketingConsent: false) remains frictionless.
    if (input.marketingConsent === true) {
      const customer = await this.customersService.getCustomerById(
        card.businessId,
        card.customerId,
      );
      if (!customer || customer.deletedAt) {
        throw new NotFoundError('Customer not found');
      }

      let isVerified = false;
      if (input.verificationToken) {
        isVerified = await this.otpService.consumeVerification(
          customer.phone,
          'consent',
          input.verificationToken,
        );
      } else if (input.otpCode) {
        const verifyRes = await this.otpService.verifyOtp(customer.phone, input.otpCode, 'consent');
        isVerified = verifyRes.valid;
        if (verifyRes.valid && typeof this.otpService.consumeVerification === 'function') {
          await this.otpService.consumeVerification(
            customer.phone,
            'consent',
            verifyRes.verificationToken,
          );
        }
      }

      if (!isVerified) {
        throw new BadRequestError(
          'Phone verification via OTP is required to opt in to marketing messages.',
        );
      }
    }

    const updated = await this.customersService.updateConsent(card.businessId, card.customerId, {
      marketingConsent: input.marketingConsent,
      source: input.source ?? 'card_page',
      privacyPolicyVersion: input.privacyPolicyVersion,
      consentTextVersion: input.consentTextVersion,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    return {
      success: true,
      marketingConsent: updated.marketingConsent,
      consentAt: updated.consentAt,
      privacyPolicyVersion: updated.privacyPolicyVersion,
      consentTextVersion: updated.consentTextVersion,
    };
  }

  async sendJoinOtp(input: RequestOtpBody): Promise<{
    success: boolean;
    phone: string;
    expiresInSeconds: number;
    cooldownSeconds: number;
  }> {
    if (input.website && input.website.trim().length > 0) {
      throw new BadRequestError('Bot submission detected');
    }
    return this.otpService.sendOtp(input.phone, input.purpose ?? 'join');
  }

  async verifyJoinOtp(input: VerifyOtpBody): Promise<{
    valid: boolean;
    verificationToken: string;
    phone: string;
  }> {
    return this.otpService.verifyOtp(input.phone, input.code, input.purpose ?? 'join');
  }
}

export const publicJoinService = new PublicJoinService();
