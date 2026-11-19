import { z } from 'zod';
import '@/platform/openapi.js';
import { programSchema } from '@/modules/programs/schemas.js';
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

export type PublicJoinParam = z.infer<typeof publicJoinParamSchema>;
export type PublicJoinBody = z.input<typeof publicJoinBodySchema>;
export type PublicJoinResultDto = z.infer<typeof publicJoinResultResponseSchema>;
