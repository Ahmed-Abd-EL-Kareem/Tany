import { z } from 'zod';
import '@/platform/openapi.js';
import { programSchema, programDesignSchema } from '@/modules/programs/schemas.js';
import { brandProfileSchema } from '@/modules/brand/schemas.js';

export const publicJoinParamSchema = z
  .object({
    programSlug: z
      .string()
      .trim()
      .min(1, 'Program slug is required')
      .openapi({ example: 'morning-coffee' }),
  })
  .strict();

export const publicJoinBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name cannot exceed 100 characters')
      .openapi({ example: 'أحمد محمود' }),
    phone: z
      .string()
      .trim()
      .min(8, 'Phone number is required')
      .max(30, 'Phone number cannot exceed 30 characters')
      .openapi({ example: '01012345678' }),
    marketingConsent: z.boolean().optional().default(false).openapi({ example: true }),
    website: z
      .string()
      .optional()
      .openapi({ example: '', description: 'Anti-bot honeypot field. Must be left blank.' }),
  })
  .strict();

export const publicJoinProgramInfoResponseSchema = z.object({
  data: z.object({
    program: programSchema,
    brand: brandProfileSchema,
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
    marketingConsent: z.boolean({
      error: 'marketingConsent is required and must be a boolean',
    }).openapi({ example: true }),
    source: z.string().trim().max(50).optional().openapi({ example: 'card_page' }),
  })
  .strict();

export const updateConsentResponseSchema = z.object({
  data: z.object({
    success: z.boolean().openapi({ example: true }),
    marketingConsent: z.boolean().openapi({ example: true }),
    consentAt: z.string().datetime().nullable().openapi({ example: '2026-11-22T07:00:00.000Z' }),
  }),
});

export type UpdateConsentBody = z.infer<typeof updateConsentBodySchema>;
export type UpdateConsentResponseDto = z.infer<typeof updateConsentResponseSchema>;

