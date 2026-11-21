import { z } from 'zod';
import '@/platform/openapi.js';

export const businessLocaleSchema = z.enum(['ar', 'en']).openapi({
  description: 'Primary language locale for the shop',
  example: 'ar',
});

export const businessProfileSchema = z.object({
  id: z.string().openapi({ example: 'biz_01hy4abc123' }),
  name: z.string().openapi({ example: 'Al-Aseel Cafe' }),
  slug: z.string().openapi({ example: 'al-aseel-cafe' }),
  status: z.string().openapi({ example: 'active' }),
  contactEmail: z.string().nullable().openapi({ example: 'contact@alaseel.eg' }),
  contactPhone: z.string().nullable().openapi({ example: '+201012345678' }),
  locale: businessLocaleSchema,
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:30:00.000Z' }),
});

export const getBusinessResponseSchema = z.object({
  data: businessProfileSchema,
});

export const updateBusinessSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Business name must be at least 2 characters')
      .max(100, 'Business name cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'Al-Aseel Roastery & Cafe' }),
    contactEmail: z
      .string()
      .trim()
      .email('Please provide a valid email address')
      .nullable()
      .optional()
      .openapi({ example: 'hello@alaseel.eg' }),
    contactPhone: z
      .string()
      .trim()
      .min(8, 'Phone number must be at least 8 characters')
      .max(20, 'Phone number cannot exceed 20 characters')
      .nullable()
      .optional()
      .openapi({ example: '+201099887766' }),
    locale: businessLocaleSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const updateBusinessResponseSchema = z.object({
  data: businessProfileSchema,
});

export const suspendBusinessBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500, 'Reason cannot exceed 500 characters')
    .optional()
    .openapi({ example: 'Terms of service violation - non-payment' }),
});

export type BusinessProfile = z.infer<typeof businessProfileSchema>;
export type UpdateBusinessInput = z.infer<typeof updateBusinessSchema>;
export type SuspendBusinessInput = z.infer<typeof suspendBusinessBodySchema>;
export type GetBusinessResponse = z.infer<typeof getBusinessResponseSchema>;
export type UpdateBusinessResponse = z.infer<typeof updateBusinessResponseSchema>;
