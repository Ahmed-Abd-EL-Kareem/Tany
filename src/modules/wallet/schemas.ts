import { z } from 'zod';
import '@/platform/openapi.js';

export const publicCardParamsSchema = z.object({
  publicId: z
    .string()
    .trim()
    .regex(/^crd_[0-9a-f]{36}$/, 'Invalid card public ID format')
    .openapi({
      param: {
        name: 'publicId',
        in: 'path',
        required: true,
      },
      example: 'crd_0123456789abcdef0123456789abcdef0123',
      description: 'Unguessable 36-character hex public card ID',
    }),
});

export const walletSaveResponseSchema = z.object({
  data: z.object({
    saveUrl: z.string().url().openapi({
      example: 'https://pay.google.com/gp/v/save/eyJhbGciOiJSUzI1Ni...',
      description: 'Signed Google Wallet Save-to-Wallet URL',
    }),
  }),
});

export type PublicCardParams = z.infer<typeof publicCardParamsSchema>;
export type WalletSaveResponse = z.infer<typeof walletSaveResponseSchema>;
