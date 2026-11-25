import { z } from 'zod';
import '@/platform/openapi.js';
import { paginationQuerySchema, paginationMetaSchema } from '@/platform/pagination.js';

export const policyVersionSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._-]{1,40}$/, 'Invalid policy version format')
  .openapi({ example: '2026-11-v1' });

export const listCustomersQuerySchema = paginationQuerySchema.extend({
  search: z
    .string()
    .trim()
    .max(100, 'Search term too long')
    .optional()
    .openapi({ example: 'أحمد', description: 'Search by customer name or phone number' }),
});

export const customerParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Customer ID is required').openapi({ example: 'cst_01hy4abc123' }),
  })
  .strict();

export const updateCustomerBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'أحمد محمود' }),
    notes: z
      .string()
      .max(2000, 'Notes cannot exceed 2000 characters')
      .nullable()
      .optional()
      .openapi({ example: 'Prefers oat milk, VIP customer' }),
  })
  .strict();

export const customerSchema = z.object({
  id: z.string().openapi({ example: 'cst_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  name: z.string().openapi({ example: 'أحمد محمود' }),
  phone: z.string().openapi({ example: '+201012345678' }),
  notes: z.string().nullable().openapi({ example: 'Prefers oat milk' }),
  marketingConsent: z.boolean().openapi({ example: true }),
  consentAt: z
    .union([z.string(), z.date()])
    .nullable()
    .openapi({ example: '2026-11-19T10:00:00.000Z' }),
  privacyPolicyVersion: z.string().nullable().openapi({ example: '2026-11-v1' }),
  consentTextVersion: z.string().nullable().openapi({ example: '2026-11-v1' }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:30:00.000Z' }),
});

export const customerResponseSchema = z.object({
  data: customerSchema,
});

export const customersListResponseSchema = z.object({
  data: z.array(customerSchema),
  meta: paginationMetaSchema,
});

export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;
export type CustomerParam = z.infer<typeof customerParamSchema>;
export type UpdateCustomerBody = z.infer<typeof updateCustomerBodySchema>;
export type CustomerDto = z.infer<typeof customerSchema>;
