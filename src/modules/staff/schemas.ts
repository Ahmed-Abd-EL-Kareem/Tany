import { z } from 'zod';
import '@/platform/openapi.js';
import { paginationMetaSchema } from '@/platform/pagination.js';

export const staffRoleSchema = z.enum(['manager', 'employee']).openapi({
  description: 'Role of the staff member in this shop',
  example: 'employee',
});

export const staffProfileSchema = z.object({
  id: z.string().openapi({ example: 'stf_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  userId: z.string().openapi({ example: 'usr_01hy4abc123' }),
  name: z.string().openapi({ example: 'Kareem Barista' }),
  email: z.string().email().openapi({ example: 'kareem@alaseel.eg' }),
  role: staffRoleSchema,
  branchIds: z.array(z.string()).openapi({ example: ['brn_main_1', 'brn_dokki_2'] }),
  dailyStampLimit: z.number().int().openapi({ example: 100 }),
  isActive: z.boolean().openapi({ example: true }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:30:00.000Z' }),
});

export const createStaffSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name cannot exceed 100 characters')
      .openapi({ example: 'Kareem Barista' }),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address')
      .openapi({ example: 'kareem@alaseel.eg' }),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password cannot exceed 128 characters')
      .openapi({ example: 'St@ffP@ss123!' }),
    role: staffRoleSchema,
    branchIds: z
      .array(z.string().trim().min(1, 'Branch ID cannot be empty'))
      .min(1, 'At least one branch must be assigned')
      .openapi({ example: ['brn_dokki_2'] }),
    dailyStampLimit: z
      .number()
      .int()
      .min(1, 'Daily stamp limit must be at least 1')
      .max(10000, 'Daily stamp limit cannot exceed 10,000')
      .default(100)
      .openapi({ example: 100 }),
  })
  .strict();

export const updateStaffSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'Kareem Head Barista' }),
    role: staffRoleSchema.optional(),
    branchIds: z
      .array(z.string().trim().min(1))
      .min(1, 'At least one branch must be assigned')
      .optional()
      .openapi({ example: ['brn_main_1', 'brn_dokki_2'] }),
    dailyStampLimit: z
      .number()
      .int()
      .min(1, 'Daily stamp limit must be at least 1')
      .max(10000, 'Daily stamp limit cannot exceed 10,000')
      .optional()
      .openapi({ example: 150 }),
    isActive: z
      .boolean()
      .optional()
      .openapi({ example: true, description: 'Reactivate or deactivate staff' }),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const resetStaffPasswordSchema = z
  .object({
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password cannot exceed 128 characters')
      .openapi({ example: 'NewSt@ffP@ss456!' }),
  })
  .strict();

export const staffIdParamSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, 'Staff profile ID is required')
    .openapi({ example: 'stf_01hy4abc123' }),
});

export const listStaffQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
  limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
  role: staffRoleSchema.optional(),
  branchId: z.string().optional().openapi({ example: 'brn_dokki_2' }),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional()
    .openapi({ example: 'true' }),
});

export const staffResponseSchema = z.object({
  data: staffProfileSchema,
});

export const listStaffResponseSchema = z.object({
  data: z.array(staffProfileSchema),
  meta: paginationMetaSchema,
});

export const resetPasswordResponseSchema = z.object({
  success: z.boolean().openapi({ example: true }),
  message: z.string().openapi({ example: 'Password reset successfully' }),
});

export type StaffProfileDto = z.infer<typeof staffProfileSchema>;
export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type ResetStaffPasswordInput = z.infer<typeof resetStaffPasswordSchema>;
export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;
