import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';

export const registerBusinessSchema = z
  .object({
    businessName: z
      .string()
      .trim()
      .min(2, 'Business name must be at least 2 characters')
      .max(100, 'Business name must not exceed 100 characters')
      .openapi({ example: 'Al-Aseel Cafe' }),
    ownerName: z
      .string()
      .trim()
      .min(2, 'Owner name must be at least 2 characters')
      .max(100, 'Owner name must not exceed 100 characters')
      .openapi({ example: 'Ahmed Hassan' }),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address')
      .openapi({ example: 'ahmed@alaseel.eg' }),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must not exceed 128 characters')
      .openapi({ example: 'P@ssw0rd123!' }),
  })
  .strict();

export type RegisterBusinessInput = z.infer<typeof registerBusinessSchema>;

export const registerBusinessResponseSchema = z.object({
  data: z.object({
    user: z.object({
      id: z.string().openapi({ example: 'usr_abc123' }),
      name: z.string().openapi({ example: 'Ahmed Hassan' }),
      email: z.string().openapi({ example: 'ahmed@alaseel.eg' }),
      role: z.string().openapi({ example: 'user' }),
    }),
    business: z.object({
      id: z.string().openapi({ example: 'biz_abc123' }),
      name: z.string().openapi({ example: 'Al-Aseel Cafe' }),
      slug: z.string().openapi({ example: 'al-aseel-cafe' }),
      status: z.string().openapi({ example: 'active' }),
    }),
    branch: z.object({
      id: z.string().openapi({ example: 'brn_abc123' }),
      name: z.string().openapi({ example: 'الفرع الرئيسي' }),
      slug: z.string().openapi({ example: 'main' }),
    }),
  }),
});

export type RegisterBusinessResponse = z.infer<typeof registerBusinessResponseSchema>;

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'CONFLICT' }),
    message: z.string().openapi({ example: 'An account with this email already exists' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'post',
  path: '/api/v1/auth/register-business',
  summary: 'Register Business & Owner',
  description:
    'Atomically creates user, organization, business profile, and initial branch in a single transaction and emits business.registered event.',
  tags: ['Auth'],
  request: {
    body: {
      content: {
        'application/json': {
          schema: registerBusinessSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Business and owner account successfully registered',
      content: {
        'application/json': {
          schema: registerBusinessResponseSchema,
        },
      },
    },
    400: {
      description: 'Invalid input payload or validation error',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    409: {
      description: 'Account with email or organization slug collision',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});

export const getMeResponseSchema = z.object({
  data: z.object({
    user: z.object({
      id: z.string().openapi({ example: 'usr_abc123' }),
      name: z.string().openapi({ example: 'Ahmed Hassan' }),
      email: z.string().openapi({ example: 'ahmed@alaseel.eg' }),
      role: z.string().openapi({ example: 'user' }),
      emailVerified: z.boolean().openapi({ example: true }),
      image: z.string().nullable().optional().openapi({ example: null }),
    }),
    role: z.string().openapi({ example: 'owner' }),
    business: z
      .object({
        id: z.string().openapi({ example: 'biz_abc123' }),
        name: z.string().openapi({ example: 'Al-Aseel Cafe' }),
        slug: z.string().openapi({ example: 'al-aseel-cafe' }),
        status: z.string().openapi({ example: 'active' }),
      })
      .nullable()
      .openapi({ description: 'Active business details, or null for platform superadmin' }),
    branches: z.array(
      z.object({
        id: z.string().openapi({ example: 'brn_abc123' }),
        name: z.string().openapi({ example: 'الفرع الرئيسي' }),
        slug: z.string().openapi({ example: 'main' }),
      }),
    ),
    brand: z
      .object({
        tokens: z.record(z.string(), z.unknown()).openapi({ example: {} }),
        logoUrl: z
          .string()
          .nullable()
          .openapi({ example: 'https://res.cloudinary.com/tany/logo.png' }),
        version: z.number().int().openapi({ example: 1 }),
      })
      .nullable()
      .openapi({ description: 'Brand theme tokens and logo for active business, or null' }),
  }),
});

export type GetMeResponse = z.infer<typeof getMeResponseSchema>;

registerRoute({
  method: 'get',
  path: '/api/v1/me',
  summary: 'Get Current User Profile & Active Business',
  description:
    'Returns authenticated user information, active shop role, business details, and active branches.',
  tags: ['Auth'],
  responses: {
    200: {
      description: 'Current user profile, active business, and accessible branches',
      content: {
        'application/json': {
          schema: getMeResponseSchema,
        },
      },
    },
    401: {
      description: 'Authentication required or session expired',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
    403: {
      description: 'User account is banned or forbidden from accessing the business',
      content: {
        'application/json': {
          schema: errorResponseSchema,
        },
      },
    },
  },
});
