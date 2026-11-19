import { z } from 'zod';
import '@/platform/openapi.js';

export const createStampBodySchema = z
  .object({
    cardId: z
      .string()
      .trim()
      .min(1, 'Card ID is required')
      .openapi({ example: 'crd_01hy4abc123', description: 'Internal ID of the loyalty card' }),
    branchId: z
      .string()
      .trim()
      .min(1, 'Branch ID is required')
      .openapi({ example: 'brn_main_1', description: 'Branch where the stamp is issued' }),
    qty: z
      .number()
      .int('Quantity must be an integer')
      .min(1, 'Quantity must be at least 1')
      .max(20, 'Quantity cannot exceed 20 stamps per transaction')
      .default(1)
      .openapi({ example: 1, description: 'Number of stamps to issue' }),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(128, 'Idempotency key cannot exceed 128 characters')
      .optional()
      .openapi({
        example: 'idem_crd_01hy4abc123_scan_1',
        description:
          'Unique idempotency key to prevent double stamping (can also be supplied in Idempotency-Key header)',
      }),
  })
  .strict();

export type CreateStampInput = z.infer<typeof createStampBodySchema>;

export const transactionSchema = z.object({
  id: z.string().openapi({ example: 'tx_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_cafe_1' }),
  branchId: z.string().openapi({ example: 'brn_main_1' }),
  cardId: z.string().openapi({ example: 'crd_01hy4abc123' }),
  staffId: z.string().openapi({ example: 'usr_emp_1' }),
  type: z.enum(['stamp', 'redeem', 'void']).openapi({ example: 'stamp' }),
  qty: z.number().int().openapi({ example: 1 }),
  idempotencyKey: z.string().openapi({ example: 'idem_crd_01hy4abc123_scan_1' }),
  createdAt: z.date().openapi({ example: '2026-11-19T14:30:00.000Z' }),
});

export const stampCardSummarySchema = z.object({
  id: z.string().openapi({ example: 'crd_01hy4abc123' }),
  stamps: z.number().int().openapi({ example: 5 }),
  rewardsAvailable: z.number().int().openapi({ example: 1 }),
  lastVisitAt: z.date().nullable().openapi({ example: '2026-11-19T14:30:00.000Z' }),
});

export const stampResultDataSchema = z.object({
  transaction: transactionSchema,
  card: stampCardSummarySchema,
  replayed: z.boolean().openapi({
    example: false,
    description: 'True if this request was an idempotent replay of an earlier transaction',
  }),
});

export const stampResponseSchema = z.object({
  data: stampResultDataSchema,
});

export type StampResponseDto = z.infer<typeof stampResponseSchema>;
export type StampResultData = z.infer<typeof stampResultDataSchema>;

export const createRedemptionBodySchema = z
  .object({
    cardId: z
      .string()
      .trim()
      .min(1, 'Card ID is required')
      .openapi({ example: 'crd_01hy4abc123', description: 'Internal ID of the loyalty card' }),
    branchId: z
      .string()
      .trim()
      .min(1, 'Branch ID is required')
      .openapi({ example: 'brn_main_1', description: 'Branch where the reward is redeemed' }),
    qty: z
      .number()
      .int('Quantity must be an integer')
      .min(1, 'Quantity must be at least 1')
      .max(10, 'Quantity cannot exceed 10 rewards per transaction')
      .default(1)
      .openapi({ example: 1, description: 'Number of rewards to redeem' }),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(128, 'Idempotency key cannot exceed 128 characters')
      .optional()
      .openapi({
        example: 'idem_redeem_01hy4abc123_scan_1',
        description:
          'Unique idempotency key to prevent double redemption (can also be supplied in Idempotency-Key header)',
      }),
  })
  .strict();

export type CreateRedemptionInput = z.infer<typeof createRedemptionBodySchema>;

export const redemptionResultDataSchema = stampResultDataSchema;
export const redemptionResponseSchema = stampResponseSchema;

export type RedemptionResultData = StampResultData;
export type RedemptionResponseDto = StampResponseDto;

export const voidStampParamsSchema = z.object({
  txId: z.string().trim().min(1, 'Transaction ID is required').openapi({
    example: 'tx_01hy4abc123',
    description: 'ID of the stamp transaction to void',
  }),
});

export type VoidStampParams = z.infer<typeof voidStampParamsSchema>;

export const voidStampBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Reason must be at least 3 characters')
      .max(255, 'Reason cannot exceed 255 characters')
      .openapi({
        example: 'Accidental double stamp at POS checkout',
        description: 'Mandatory reason for voiding the transaction',
      }),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(128, 'Idempotency key cannot exceed 128 characters')
      .optional()
      .openapi({
        example: 'idem_void_01hy4abc123_mgr_1',
        description:
          'Unique idempotency key to prevent double voiding (can also be supplied in Idempotency-Key header)',
      }),
  })
  .strict();

export type VoidStampInput = z.infer<typeof voidStampBodySchema>;

export const voidResultDataSchema = z.object({
  transaction: transactionSchema,
  voidedTransactionId: z.string().openapi({
    example: 'tx_01hy4abc123',
    description: 'The ID of the original transaction that was voided',
  }),
  card: stampCardSummarySchema,
  reason: z.string().openapi({
    example: 'Accidental double stamp at POS checkout',
    description: 'The recorded reason for voiding',
  }),
  replayed: z.boolean().openapi({
    example: false,
    description: 'True if this request was an idempotent replay of an earlier void',
  }),
});

export const voidResponseSchema = z.object({
  data: voidResultDataSchema,
});

export type VoidResultData = z.infer<typeof voidResultDataSchema>;
export type VoidResponseDto = z.infer<typeof voidResponseSchema>;

