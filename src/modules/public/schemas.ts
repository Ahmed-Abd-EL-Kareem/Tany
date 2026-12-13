import { z } from 'zod';
import '@/platform/openapi.js';
import { programSchema, programDesignSchema } from '@/modules/programs/index.js';
import { brandProfileSchema } from '@/modules/brand/index.js';
import { policyVersionSchema } from '@/modules/customers/index.js';

export const publicJoinParamSchema = z
  .object({
    programSlug: z
      .string()
      .trim()
      .min(1, 'Program slug is required')
      .max(80, 'Program slug too long')
      .regex(/^[a-z0-9\u0621-\u064a-]+$/, 'Invalid slug format')
      .openapi({ example: 'morning-coffee' }),
  })
  .strict();

const SAFE_NAME_REGEX = /^[^\u0000-\u001f\u007f<>]+$/;
const SAFE_PHONE_CHARS_REGEX = /^[\d\u0660-\u0669\u06F0-\u06F9+\s().-]+$/;

export const publicJoinBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name cannot exceed 100 characters')
      .regex(SAFE_NAME_REGEX, 'Name contains invalid characters')
      .openapi({ example: 'أحمد محمود' }),
    phone: z
      .string()
      .trim()
      .min(8, 'Phone number is required')
      .max(30, 'Phone number cannot exceed 30 characters')
      .regex(SAFE_PHONE_CHARS_REGEX, 'Phone number contains invalid characters')
      .openapi({ example: '01012345678' }),
    marketingConsent: z.boolean().optional().default(false).openapi({ example: true }),
    privacyPolicyVersion: policyVersionSchema.optional().openapi({
      example: '2026-11-v1',
      description: 'Version of the privacy policy accepted by the customer',
    }),
    consentTextVersion: policyVersionSchema.optional().openapi({
      example: '2026-11-v1',
      description: 'Version of the marketing consent text shown to the customer',
    }),
    otpCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'OTP code must be 6 digits')
      .optional()
      .openapi({
        example: '123456',
        description: '6-digit OTP code (required when phone OTP is enabled)',
      }),
    verificationToken: z
      .string()
      .trim()
      .max(500, 'Verification token too long')
      .optional()
      .openapi({ example: 'token_123', description: 'Verification token from /public/otp/verify' }),
    website: z
      .string()
      .max(500)
      .optional()
      .openapi({ example: '', description: 'Anti-bot honeypot field. Must be left blank.' }),
  })
  .strict();

export const requestOtpBodySchema = z
  .object({
    phone: z
      .string()
      .trim()
      .min(8, 'Phone number is required')
      .max(30, 'Phone number cannot exceed 30 characters')
      .regex(SAFE_PHONE_CHARS_REGEX, 'Phone number contains invalid characters')
      .openapi({ example: '01012345678' }),
    purpose: z.enum(['join', 'consent']).default('join').openapi({ example: 'join' }),
    website: z
      .string()
      .max(500)
      .optional()
      .openapi({ example: '', description: 'Anti-bot honeypot field. Must be left blank.' }),
  })
  .strict();

export type RequestOtpBody = z.infer<typeof requestOtpBodySchema>;

export const verifyOtpBodySchema = z
  .object({
    phone: z
      .string()
      .trim()
      .min(8, 'Phone number is required')
      .max(30, 'Phone number cannot exceed 30 characters')
      .regex(SAFE_PHONE_CHARS_REGEX, 'Phone number contains invalid characters')
      .openapi({ example: '01012345678' }),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Verification code must be 6 digits')
      .openapi({ example: '123456' }),
    purpose: z.enum(['join', 'consent']).default('join').openapi({ example: 'join' }),
  })
  .strict();

export type VerifyOtpBody = z.infer<typeof verifyOtpBodySchema>;

export const requestOtpResponseSchema = z.object({
  data: z.object({
    success: z.boolean().openapi({ example: true }),
    phone: z.string().openapi({ example: '+201012345678' }),
    expiresInSeconds: z.number().openapi({ example: 300 }),
    cooldownSeconds: z.number().openapi({ example: 60 }),
  }),
});

export const verifyOtpResponseSchema = z.object({
  data: z.object({
    valid: z.boolean().openapi({ example: true }),
    verificationToken: z.string().openapi({ example: 'abc123token' }),
    phone: z.string().openapi({ example: '+201012345678' }),
  }),
});

export const publicJoinProgramInfoResponseSchema = z.object({
  data: z.object({
    program: programSchema,
    brand: brandProfileSchema,
    policy: z.object({
      privacyPolicyVersion: z.string().openapi({ example: '2026-11-v1' }),
      consentTextVersion: z.string().openapi({ example: '2026-11-v1' }),
    }),
  }),
});

export const publicJoinResultResponseSchema = z.object({
  data: z.object({
    card: z.object({
      publicId: z.string().openapi({ example: 'crd_01hy4abc123' }),
      stamps: z.number().int().openapi({ example: 0 }),
      rewardsAvailable: z.number().int().openapi({ example: 0 }),
    }),
    customer: z.object({
      id: z.string().openapi({ example: 'cst_01hy4abc123' }),
      name: z.string().openapi({ example: 'أحمد محمود' }),
      phone: z.string().openapi({ example: '+201012345678' }),
    }),
    program: programSchema,
    brand: brandProfileSchema,
    isNewCard: z.boolean().openapi({ example: true }),
  }),
});

export const publicCardParamSchema = z
  .object({
    publicId: z
      .string()
      .trim()
      .regex(/^crd_[0-9a-f]{36}$/, 'Invalid card public ID format')
      .openapi({ example: 'crd_0123456789abcdef0123456789abcdef0123' }),
  })
  .strict();

export const publicCardResponseSchema = z.object({
  data: z.object({
    card: z.object({
      publicId: z.string().openapi({ example: 'crd_0123456789abcdef0123456789abcdef0123' }),
      stamps: z.number().int().openapi({ example: 3 }),
      rewardsAvailable: z.number().int().openapi({ example: 1 }),
      lastVisitAt: z
        .string()
        .datetime()
        .nullable()
        .openapi({ example: '2026-11-19T10:00:00.000Z' }),
    }),
    program: z.object({
      name: z.string().openapi({ example: 'برنامج قهوة الصباح' }),
      slug: z.string().openapi({ example: 'morning-coffee' }),
      type: z.string().openapi({ example: 'stamps' }),
      stampsRequired: z.number().int().openapi({ example: 10 }),
      rewardText: z.string().openapi({ example: 'مشروب مجاني' }),
      design: programDesignSchema,
      status: z.string().openapi({ example: 'published' }),
    }),
    brand: brandProfileSchema,
    customer: z.object({
      name: z.string().openapi({ example: 'أحمد محمود' }),
    }),
  }),
});

export type PublicJoinParam = z.infer<typeof publicJoinParamSchema>;
export type PublicJoinBody = z.input<typeof publicJoinBodySchema>;
export type PublicJoinResultDto = z.infer<typeof publicJoinResultResponseSchema>;
export type PublicCardParam = z.infer<typeof publicCardParamSchema>;
export type PublicCardResponseDto = z.infer<typeof publicCardResponseSchema>;

export const updateConsentBodySchema = z
  .object({
    marketingConsent: z
      .boolean({
        error: 'marketingConsent is required and must be a boolean',
      })
      .openapi({ example: true }),
    source: z.string().trim().min(1).max(50).optional().openapi({ example: 'card_page' }),
    privacyPolicyVersion: policyVersionSchema.optional(),
    consentTextVersion: policyVersionSchema.optional(),
    otpCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'OTP code must be 6 digits')
      .optional()
      .openapi({
        example: '123456',
        description:
          '6-digit OTP code verified for purpose "consent" (required when setting marketingConsent: true)',
      }),
    verificationToken: z
      .string()
      .trim()
      .max(500, 'Verification token too long')
      .optional()
      .openapi({
        example: 'token_123',
        description:
          'Verification token from /public/otp/verify with purpose "consent" (required when setting marketingConsent: true)',
      }),
  })
  .strict();

export const updateConsentResponseSchema = z.object({
  data: z.object({
    success: z.boolean().openapi({ example: true }),
    marketingConsent: z.boolean().openapi({ example: true }),
    consentAt: z.string().datetime().nullable().openapi({ example: '2026-11-22T07:00:00.000Z' }),
    privacyPolicyVersion: z.string().nullable().openapi({ example: '2026-11-v1' }),
    consentTextVersion: z.string().nullable().openapi({ example: '2026-11-v1' }),
  }),
});

export type UpdateConsentBody = z.infer<typeof updateConsentBodySchema>;
export type UpdateConsentResponseDto = z.infer<typeof updateConsentResponseSchema>;
