import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import {
  publicJoinParamSchema,
  publicJoinBodySchema,
  publicJoinProgramInfoResponseSchema,
  publicJoinResultResponseSchema,
  publicCardParamSchema,
  publicCardResponseSchema,
  updateConsentBodySchema,
  updateConsentResponseSchema,
  requestOtpBodySchema,
  requestOtpResponseSchema,
  verifyOtpBodySchema,
  verifyOtpResponseSchema,
} from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'NOT_FOUND' }),
    message: z.string().openapi({ example: 'Program not found' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/public/join/{programSlug}',
  summary: 'Get Public Program Details for Join Page',
  description:
    'Public endpoint returning published program details and shop branding for customer enrollment UI.',
  tags: ['Public'],
  request: {
    params: publicJoinParamSchema,
  },
  responses: {
    200: {
      description: 'Program and brand details',
      content: {
        'application/json': {
          schema: publicJoinProgramInfoResponseSchema,
        },
      },
    },
    400: {
      description: 'Program is not published or archived',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/public/join/{programSlug}',
  summary: 'Customer Self-Enrollment (Public Join)',
  description:
    'Enrolls a customer by phone number into the published loyalty program, deduplicating records per business and issuing/retrieving their card.',
  tags: ['Public'],
  request: {
    params: publicJoinParamSchema,
    body: {
      content: {
        'application/json': {
          schema: publicJoinBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Customer enrolled and card issued or retrieved',
      content: {
        'application/json': {
          schema: publicJoinResultResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid Egyptian mobile number, bot submission, or program not published',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Program not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Too many join attempts from this IP address or phone number',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/public/cards/{publicId}',
  summary: 'Get Public Browser Fallback Card Details',
  description:
    'Public endpoint returning browser fallback loyalty card details, current stamp progress, reward goal, and shop branding for unauthenticated customers.',
  tags: ['Public'],
  request: {
    params: publicCardParamSchema,
  },
  responses: {
    200: {
      description: 'Card details, program goals, and brand aesthetic',
      content: {
        'application/json': {
          schema: publicCardResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid card public ID format',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Card, program, or customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Too many card view requests from this IP address',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'patch',
  path: '/api/v1/public/cards/{publicId}/consent',
  summary: 'Update Customer Marketing Consent (Opt In / Opt Out)',
  description:
    'Public endpoint allowing card holders to update their marketing consent preferences directly using their unguessable card public ID. Opting out (marketingConsent: false) requires no verification; opting in (marketingConsent: true) requires OTP phone verification with purpose "consent".',
  tags: ['Public'],
  request: {
    params: publicCardParamSchema,
    body: {
      content: {
        'application/json': {
          schema: updateConsentBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Consent updated successfully',
      content: {
        'application/json': {
          schema: updateConsentResponseSchema,
        },
      },
    },
    400: {
      description:
        'Invalid input, invalid card public ID format, or missing/invalid OTP verification when opting in',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    404: {
      description: 'Card or customer not found',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Too many requests from this IP address',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/public/otp/send',
  summary: 'Request Phone Verification OTP Code',
  description:
    'Public endpoint to generate and send a 6-digit verification OTP code via WhatsApp/SMS. Rate limited and enforced with a resend cooldown.',
  tags: ['Public'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: requestOtpBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'OTP code dispatched successfully',
      content: {
        'application/json': {
          schema: requestOtpResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid phone number or bot submission',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Resend cooldown active or too many attempts',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/public/otp/verify',
  summary: 'Verify Phone OTP Code',
  description:
    'Public endpoint to verify an OTP code against its HMAC-SHA256 hash. Enforces a maximum attempt limit (3 attempts) before code invalidation and issues a short-lived verification token.',
  tags: ['Public'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: verifyOtpBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'OTP verified successfully and verification token issued',
      content: {
        'application/json': {
          schema: verifyOtpResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid code, expired code, or maximum attempts exceeded',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    429: {
      description: 'Too many verification attempts',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
