import { z } from 'zod';
import '@/platform/openapi.js';
import { paginationMetaSchema } from '@/platform/pagination.js';

export const branchSchema = z.object({
  id: z.string().openapi({ example: 'brn_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  name: z.string().openapi({ example: 'فرع الدقي' }),
  slug: z.string().openapi({ example: 'dokki' }),
  address: z.string().nullable().openapi({ example: '15 شارع مصدق، الدقي، الجيزة' }),
  phone: z.string().nullable().openapi({ example: '+201012345678' }),
  isActive: z.boolean().openapi({ example: true }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:30:00.000Z' }),
});

export const createBranchSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Branch name must be at least 2 characters')
      .max(100, 'Branch name cannot exceed 100 characters')
      .openapi({ example: 'فرع الدقي' }),
    slug: z
      .string()
      .trim()
      .min(2, 'Slug must be at least 2 characters')
      .max(100, 'Slug cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'dokki' }),
    address: z
      .string()
      .trim()
      .max(255, 'Address cannot exceed 255 characters')
      .nullable()
      .optional()
      .openapi({ example: '15 شارع مصدق، الدقي، الجيزة' }),
    phone: z
      .string()
      .trim()
      .min(8, 'Phone number must be at least 8 digits')
      .max(20, 'Phone number cannot exceed 20 characters')
      .nullable()
      .optional()
      .openapi({ example: '+201012345678' }),
  })
  .strict();

export const updateBranchSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Branch name must be at least 2 characters')
      .max(100, 'Branch name cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'فرع الدقي الرئيسي' }),
    slug: z
      .string()
      .trim()
      .min(2, 'Slug must be at least 2 characters')
      .max(100, 'Slug cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'dokki-main' }),
    address: z
      .string()
      .trim()
      .max(255, 'Address cannot exceed 255 characters')
      .nullable()
      .optional()
      .openapi({ example: '20 شارع مصدق، الدقي' }),
    phone: z
      .string()
      .trim()
      .min(8, 'Phone number must be at least 8 digits')
      .max(20, 'Phone number cannot exceed 20 characters')
      .nullable()
      .optional()
      .openapi({ example: '+201099887766' }),
    isActive: z
      .boolean()
      .optional()
      .openapi({ example: true, description: 'Reactivate or deactivate branch' }),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const branchIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Branch ID is required').openapi({ example: 'brn_01hy4abc123' }),
});

export const listBranchesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
  limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional()
    .openapi({ example: 'true' }),
});

export const branchResponseSchema = z.object({
  data: branchSchema,
});

export const listBranchesResponseSchema = z.object({
  data: z.array(branchSchema),
  meta: paginationMetaSchema,
});

export type BranchDto = z.infer<typeof branchSchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type ListBranchesQuery = z.infer<typeof listBranchesQuerySchema>;
