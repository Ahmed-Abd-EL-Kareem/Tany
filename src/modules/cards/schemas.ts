import { z } from 'zod';
import '@/platform/openapi.js';
import { isValidCardTokenFormat } from './tokens.js';
import { isValidEgyptianPhone } from '@/platform/phone.js';

export const cardsLookupQuerySchema = z
  .object({
    token: z
      .string()
      .trim()
      .optional()
      .openapi({
        example: 'tok_0123456789abcdef0123456789abcdef0123456789abcdef',
        description: 'Plain card token scanned from customer card QR/barcode',
      }),
    phone: z
      .string()
      .trim()
      .optional()
      .openapi({
        example: '01012345678',
        description: 'Customer Egyptian mobile phone number',
      }),
    programId: z
      .string()
      .trim()
      .optional()
      .openapi({
        example: 'prg_01hy4abc123',
        description: 'Optional program ID to disambiguate when customer has multiple cards',
      }),
    branchId: z
      .string()
      .trim()
      .optional()
      .openapi({
        example: 'brn_main_1',
        description: 'Optional branch ID for staff terminal context',
      }),
  })
  .superRefine((data, ctx) => {
    const hasToken = Boolean(data.token);
    const hasPhone = Boolean(data.phone);

    if (!hasToken && !hasPhone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Either token or phone query parameter is required',
        path: ['token'],
      });
      return;
    }

    if (hasToken && hasPhone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either token or phone, not both',
        path: ['token'],
      });
      return;
    }

    if (hasToken && !isValidCardTokenFormat(data.token)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid card token format. Expected tok_<48 hex chars>',
        path: ['token'],
      });
    }

    if (hasPhone && !isValidEgyptianPhone(data.phone!)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid Egyptian mobile phone number',
        path: ['phone'],
      });
    }
  });

export type CardsLookupQuery = z.infer<typeof cardsLookupQuerySchema>;

export const cardLookupCardSchema = z.object({
  id: z.string().openapi({ example: 'crd_01hy4abc123' }),
  publicId: z.string().openapi({ example: 'crd_0123456789abcdef0123456789abcdef0123' }),
  stamps: z.number().int().openapi({ example: 4 }),
  rewardsAvailable: z.number().int().openapi({ example: 1 }),
  lastVisitAt: z.date().nullable().openapi({ example: '2026-11-19T14:20:00.000Z' }),
});

export const cardLookupCustomerSchema = z.object({
  id: z.string().openapi({ example: 'cst_01hy4abc123' }),
  name: z.string().openapi({ example: 'أحمد محمود' }),
  phone: z.string().openapi({ example: '+201012345678' }),
});

export const cardLookupProgramSchema = z.object({
  id: z.string().openapi({ example: 'prg_01hy4abc123' }),
  name: z.string().openapi({ example: 'قهوة كلاسيك' }),
  stampsRequired: z.number().int().openapi({ example: 8 }),
  rewardText: z.string().openapi({ example: 'مشروب مجاني' }),
  status: z.string().openapi({ example: 'published' }),
});

export const cardLookupProgressSchema = z.object({
  stampsUntilReward: z.number().int().openapi({ example: 4 }),
  isRewardAvailable: z.boolean().openapi({ example: true }),
});

export const cardLookupPayloadSchema = z.object({
  card: cardLookupCardSchema,
  customer: cardLookupCustomerSchema,
  program: cardLookupProgramSchema,
  progress: cardLookupProgressSchema,
});

export const cardLookupResponseSchema = z.object({
  data: cardLookupPayloadSchema,
});

export type CardLookupPayload = z.infer<typeof cardLookupPayloadSchema>;
export type CardLookupResponseDto = z.infer<typeof cardLookupResponseSchema>;
