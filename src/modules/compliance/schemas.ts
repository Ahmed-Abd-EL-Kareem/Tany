import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

export const publicCardParamSchema = z.object({
  publicId: z
    .string()
    .regex(/^crd_[0-9a-f]{36}$/, 'Invalid card public ID format')
    .openapi({ example: 'crd_a1b2c3d4e5f60718293a4b5c6d7e8f901234' }),
});

export const privacyRequestTypeSchema = z.enum(['export', 'delete']);
export const privacyRequestStatusSchema = z.enum([
  'pending',
  'processing',
  'completed',
  'rejected',
]);
export const privacyRequestSourceSchema = z.enum(['public_card', 'owner']);

export const publicDataRequestBodySchema = z
  .object({
    type: privacyRequestTypeSchema.openapi({ example: 'export' }),
    reason: z.string().trim().min(1).max(500).optional().openapi({
      example: 'Requesting a copy of my personal data under PDPL',
    }),
  })
  .strict();

export const listPrivacyRequestsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: privacyRequestStatusSchema.optional(),
    type: privacyRequestTypeSchema.optional(),
  })
  .strict();

export const handleExistingPrivacyRequestBodySchema = z
  .object({
    requestId: z.string().trim().min(1).openapi({ example: 'prv_1234567890abcdef' }),
    action: z.enum(['approve', 'reject']).openapi({ example: 'approve' }),
    note: z.string().trim().min(1).max(500).optional().openapi({
      example: 'Verified and processed by shop owner',
    }),
  })
  .strict();

export const createDirectPrivacyRequestBodySchema = z
  .object({
    customerId: z.string().trim().min(1).openapi({ example: 'cst_1234567890' }),
    type: privacyRequestTypeSchema.openapi({ example: 'delete' }),
    reason: z.string().trim().min(1).max(500).optional().openapi({
      example: 'Customer requested deletion in person',
    }),
  })
  .strict();

export const handlePrivacyRequestBodySchema = z.union([
  handleExistingPrivacyRequestBodySchema,
  createDirectPrivacyRequestBodySchema,
]);

export const privacyRequestDtoSchema = z.object({
  id: z.string(),
  businessId: z.string(),
  customerId: z.string(),
  cardPublicId: z.string().nullable(),
  type: privacyRequestTypeSchema,
  status: privacyRequestStatusSchema,
  source: privacyRequestSourceSchema,
  reason: z.string().nullable(),
  requestedBy: z.string().nullable(),
  handledBy: z.string().nullable(),
  completedAt: z.union([z.date(), z.string()]).nullable(),
  createdAt: z.union([z.date(), z.string()]),
  updatedAt: z.union([z.date(), z.string()]),
});

export const customerExportDataSchema = z.object({
  exportedAt: z.string(),
  businessId: z.string(),
  customer: z.object({
    id: z.string(),
    name: z.string(),
    phone: z.string(),
    marketingConsent: z.boolean(),
    consentAt: z.union([z.date(), z.string()]).nullable(),
    consentSource: z.string().nullable(),
    privacyPolicyVersion: z.string().nullable(),
    consentTextVersion: z.string().nullable(),
    createdAt: z.union([z.date(), z.string()]),
    updatedAt: z.union([z.date(), z.string()]),
  }),
  cards: z.array(
    z.object({
      id: z.string(),
      publicId: z.string(),
      programId: z.string(),
      stamps: z.number().int(),
      rewardsAvailable: z.number().int(),
      lastVisitAt: z.union([z.date(), z.string()]).nullable(),
      createdAt: z.union([z.date(), z.string()]),
      updatedAt: z.union([z.date(), z.string()]),
    }),
  ),
  consentHistory: z.array(
    z.object({
      id: z.string(),
      consent: z.boolean(),
      source: z.string(),
      privacyPolicyVersion: z.string().nullable(),
      consentTextVersion: z.string().nullable(),
      createdAt: z.union([z.date(), z.string()]),
    }),
  ),
  privacyRequests: z.array(
    z.object({
      id: z.string(),
      type: privacyRequestTypeSchema,
      status: privacyRequestStatusSchema,
      source: privacyRequestSourceSchema,
      reason: z.string().nullable(),
      createdAt: z.union([z.date(), z.string()]),
      completedAt: z.union([z.date(), z.string()]).nullable(),
    }),
  ),
});

export const publicDataRequestResponseSchema = z.object({
  data: privacyRequestDtoSchema,
});

export const listPrivacyRequestsResponseSchema = z.object({
  data: z.array(privacyRequestDtoSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export const handlePrivacyRequestResponseSchema = z.object({
  data: z.object({
    request: privacyRequestDtoSchema,
    exportData: customerExportDataSchema.optional(),
  }),
});

export type PublicCardParam = z.infer<typeof publicCardParamSchema>;
export type PublicDataRequestBody = z.infer<typeof publicDataRequestBodySchema>;
export type ListPrivacyRequestsQuery = z.infer<typeof listPrivacyRequestsQuerySchema>;
export type HandleExistingPrivacyRequestBody = z.infer<
  typeof handleExistingPrivacyRequestBodySchema
>;
export type CreateDirectPrivacyRequestBody = z.infer<typeof createDirectPrivacyRequestBodySchema>;
export type HandlePrivacyRequestBody = z.infer<typeof handlePrivacyRequestBodySchema>;
export type PrivacyRequestDto = z.infer<typeof privacyRequestDtoSchema>;
export type CustomerExportData = z.infer<typeof customerExportDataSchema>;
