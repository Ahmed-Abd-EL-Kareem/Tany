import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import { publicCardParamsSchema, walletSaveResponseSchema } from './schemas.js';
import { googleCallbackBodySchema, googleCallbackResponseSchema } from './callback.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Card not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/public/cards/{publicId}/google-wallet',
  summary: 'Generate Save to Google Wallet Link',
  description:
    'Returns a signed Google Wallet Save-to-Wallet JWT link for a loyalty card, allowing the customer to save their pass directly to Google Wallet.',
  tags: ['Wallet', 'Public'],
  request: {
    params: publicCardParamsSchema,
  },
  responses: {
    200: {
      description: 'Signed Save-to-Google-Wallet URL',
      content: {
        'application/json': {
          schema: walletSaveResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid public ID format',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Card or program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/google/callback',
  summary: 'Google Wallet Pass Event Callback',
  description:
    'Receives save/delete callbacks from Google Wallet and updates internal pass state with signature verification.',
  tags: ['Wallet'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: googleCallbackBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Callback processed successfully',
      content: {
        'application/json': {
          schema: googleCallbackResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid callback payload',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Invalid or missing signature',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

