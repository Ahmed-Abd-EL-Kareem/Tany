import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { validateBody } from '@/middleware/validate.js';
import { errorHandler } from '@/middleware/error-handler.js';
import {
  createRequestPublicOtpHandler,
  createVerifyPublicOtpHandler,
  createPublicJoinHandler,
} from '@/modules/public/controller.js';
import {
  requestOtpBodySchema,
  verifyOtpBodySchema,
  publicJoinBodySchema,
} from '@/modules/public/schemas.js';
import { PublicJoinService } from '@/modules/public/service.js';
import { BadRequestError, TooManyRequestsError } from '@/platform/errors.js';
import type { OtpService } from '@/modules/messaging/otp.js';

describe('Public OTP Routes & Join Verification (Step 8.3)', () => {
  let app: express.Express;
  let mockService: Partial<PublicJoinService>;

  beforeEach(() => {
    mockService = {
      sendJoinOtp: vi.fn(async (input) => {
        if (input.phone.includes('9999')) {
          throw new TooManyRequestsError('يرجى الانتظار قبل إعادة طلب رمز التحقق');
        }
        return {
          success: true,
          phone: '+201012345678',
          expiresInSeconds: 300,
          cooldownSeconds: 60,
        };
      }),
      verifyJoinOtp: vi.fn(async (input) => {
        if (input.code === '000000') {
          throw new BadRequestError('Invalid verification code');
        }
        return {
          valid: true,
          verificationToken: 'token_mock_1234567890',
          phone: '+201012345678',
        };
      }),
      joinProgram: vi.fn(async (_slug, input) => {
        return {
          card: { publicId: 'crd_123', stamps: 0, rewardsAvailable: 0 },
          customer: { id: 'cst_123', name: input.name, phone: '+201012345678' },
          // Test stubs for program and brand
          program: {} as unknown as never,
          brand: {} as unknown as never,
          isNewCard: true,
        };
      }),
    };

    app = express();
    app.use(express.json());

    app.post(
      '/api/v1/public/otp/send',
      validateBody(requestOtpBodySchema),
      createRequestPublicOtpHandler(mockService as unknown as PublicJoinService),
    );

    app.post(
      '/api/v1/public/otp/verify',
      validateBody(verifyOtpBodySchema),
      createVerifyPublicOtpHandler(mockService as unknown as PublicJoinService),
    );

    app.post(
      '/api/v1/public/join/:programSlug',
      validateBody(publicJoinBodySchema),
      createPublicJoinHandler(mockService as unknown as PublicJoinService),
    );

    app.use(errorHandler);
  });

  describe('POST /api/v1/public/otp/send', () => {
    it('successfully requests OTP code for valid Egyptian phone', async () => {
      const res = await request(app)
        .post('/api/v1/public/otp/send')
        .send({ phone: '01012345678', purpose: 'join' });

      expect(res.status).toBe(200);
      expect(res.body.data.success).toBe(true);
      expect(res.body.data.phone).toBe('+201012345678');
      expect(res.body.data.expiresInSeconds).toBe(300);
      expect(res.body.data.cooldownSeconds).toBe(60);
      expect(mockService.sendJoinOtp).toHaveBeenCalledWith(
        expect.objectContaining({ phone: '01012345678', purpose: 'join' }),
      );
    });

    it('rejects missing or invalid phone number', async () => {
      const res = await request(app)
        .post('/api/v1/public/otp/send')
        .send({ phone: '123' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.message).toBe('Validation failed');
    });

    it('handles cooldown rate-limit error with 429', async () => {
      const res = await request(app)
        .post('/api/v1/public/otp/send')
        .send({ phone: '01099999999' });

      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('POST /api/v1/public/otp/verify', () => {
    it('verifies valid 6-digit code and returns token', async () => {
      const res = await request(app)
        .post('/api/v1/public/otp/verify')
        .send({ phone: '01012345678', code: '123456', purpose: 'join' });

      expect(res.status).toBe(200);
      expect(res.body.data.valid).toBe(true);
      expect(res.body.data.verificationToken).toBe('token_mock_1234567890');
      expect(res.body.data.phone).toBe('+201012345678');
      expect(mockService.verifyJoinOtp).toHaveBeenCalledWith(
        expect.objectContaining({ phone: '01012345678', code: '123456' }),
      );
    });

    it('rejects invalid code format (not 6 digits)', async () => {
      const res = await request(app)
        .post('/api/v1/public/otp/verify')
        .send({ phone: '01012345678', code: '12a45' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.message).toBe('Validation failed');
    });

    it('returns 400 when service rejects mismatched code', async () => {
      const res = await request(app)
        .post('/api/v1/public/otp/verify')
        .send({ phone: '01012345678', code: '000000' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
      expect(res.body.error.message).toContain('Invalid verification code');
    });
  });

  describe('Join Program Feature-Flag Enforcement', () => {
    it('allows join without OTP when PHONE_OTP_ENABLED is false (default)', async () => {
      // In default config, PHONE_OTP_ENABLED is false
      const res = await request(app)
        .post('/api/v1/public/join/morning-coffee')
        .send({
          name: 'أحمد محمود',
          phone: '01012345678',
          marketingConsent: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.card.publicId).toBe('crd_123');
    });

    it('enforces OTP verification when PHONE_OTP_ENABLED is true', async () => {
      const mockOtpService: Partial<OtpService> = {
        consumeVerification: vi.fn(async (_phone, _purpose, token) => {
          return token === 'valid_token_xyz';
        }),
        verifyOtp: vi.fn(async (_phone, code) => {
          if (code === '654321') {
            return { valid: true, verificationToken: 'tok', phone: '+201012345678' };
          }
          throw new BadRequestError('Invalid verification code');
        }),
      };

      const mockProgramsRepo = {
        findBySlug: vi.fn(async () => ({
          id: 'prg_1',
          businessId: 'biz_1',
          slug: 'coffee',
          status: 'published',
        })),
      };
      const mockBusinessRepo = {
        findById: vi.fn(async () => ({ id: 'biz_1', status: 'active' })),
      };
      const mockCustomersService = {
        findOrCreateCustomer: vi.fn(async (input) => ({
          customer: { id: 'cst_1', name: input.name, phone: input.phone },
          isNew: true,
        })),
      };
      const mockCardsService = {
        issueOrGetCard: vi.fn(async () => ({
          card: { publicId: 'crd_verified', stamps: 0, rewardsAvailable: 0 },
          isNew: true,
        })),
      };
      const mockBrandService = {
        getBrand: vi.fn(async () => ({} as unknown as never)),
      };

      const realService = new PublicJoinService({
        programsRepository: mockProgramsRepo as unknown as never,
        businessRepository: mockBusinessRepo as unknown as never,
        customersService: mockCustomersService as unknown as never,
        cardsService: mockCardsService as unknown as never,
        brandService: mockBrandService as unknown as never,
        otpService: mockOtpService as unknown as OtpService,
        phoneOtpEnabled: true,
      });

      // 1. Join without OTP or token fails
      await expect(
        realService.joinProgram('coffee', {
          name: 'سارة',
          phone: '01012345678',
          marketingConsent: true,
        }),
      ).rejects.toThrow(/Phone verification is required/);

      // 2. Join with invalid verification token fails
      await expect(
        realService.joinProgram('coffee', {
          name: 'سارة',
          phone: '01012345678',
          marketingConsent: true,
          verificationToken: 'bad_token',
        }),
      ).rejects.toThrow(/Phone verification is required/);

      // 3. Join with valid verification token succeeds
      const successWithToken = await realService.joinProgram('coffee', {
        name: 'سارة',
        phone: '01012345678',
        marketingConsent: true,
        verificationToken: 'valid_token_xyz',
      });
      expect(successWithToken.card.publicId).toBe('crd_verified');

      // 4. Join with valid inline OTP code succeeds
      const successWithOtp = await realService.joinProgram('coffee', {
        name: 'سارة',
        phone: '01012345678',
        marketingConsent: true,
        otpCode: '654321',
      });
      expect(successWithOtp.card.publicId).toBe('crd_verified');
    });
  });
});
