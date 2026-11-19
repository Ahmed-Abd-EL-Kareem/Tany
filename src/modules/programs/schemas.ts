import { z } from 'zod';
import '@/platform/openapi.js';
import { paginationMetaSchema } from '@/platform/pagination.js';

export const programDesignSchema = z
  .object({
    primaryColor: z
      .string()
      .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a valid hex color')
      .optional()
      .openapi({ example: '#3B82F6' }),
    secondaryColor: z
      .string()
      .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a valid hex color')
      .optional()
      .openapi({ example: '#1E40AF' }),
    accentColor: z
      .string()
      .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a valid hex color')
      .optional()
      .openapi({ example: '#F59E0B' }),
    icon: z.string().trim().min(1).max(50).optional().openapi({ example: 'coffee' }),
    description: z
      .string()
      .trim()
      .max(500)
      .optional()
      .openapi({ example: 'Buy 9 coffees and get the 10th free' }),
    carryOver: z
      .boolean()
      .optional()
      .openapi({
        example: true,
        description: 'Whether excess stamps carry over when a reward threshold is reached',
      }),
  })
  .strict();

export const programSchema = z.object({
  id: z.string().openapi({ example: 'prg_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  name: z.string().openapi({ example: 'برنامج قهوة الصباح' }),
  slug: z.string().openapi({ example: 'morning-coffee' }),
  type: z.enum(['stamps', 'points']).openapi({ example: 'stamps' }),
  stampsRequired: z.number().int().openapi({ example: 10 }),
  rewardText: z.string().openapi({ example: 'مشروب مجاني من اختيارك' }),
  status: z.enum(['draft', 'published', 'archived']).openapi({ example: 'draft' }),
  design: programDesignSchema.openapi({
    example: {
      primaryColor: '#3B82F6',
      icon: 'coffee',
    },
  }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:30:00.000Z' }),
});

export const createProgramSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Program name must be at least 2 characters')
      .max(100, 'Program name cannot exceed 100 characters')
      .openapi({ example: 'برنامج قهوة الصباح' }),
    slug: z
      .string()
      .trim()
      .min(2, 'Slug must be at least 2 characters')
      .max(100, 'Slug cannot exceed 100 characters')
      .regex(
        /^[a-z0-9\u0621-\u064A]+(-[a-z0-9\u0621-\u064A]+)*$/,
        'Slug must consist of lowercase letters, Arabic characters, numbers, and single hyphens',
      )
      .optional()
      .openapi({ example: 'morning-coffee' }),
    type: z.enum(['stamps', 'points']).optional().default('stamps').openapi({ example: 'stamps' }),
    stampsRequired: z
      .number()
      .int('stampsRequired must be an integer')
      .min(2, 'stampsRequired must be at least 2')
      .max(100, 'stampsRequired cannot exceed 100')
      .openapi({ example: 10 }),
    rewardText: z
      .string()
      .trim()
      .min(2, 'Reward description must be at least 2 characters')
      .max(255, 'Reward description cannot exceed 255 characters')
      .openapi({ example: 'مشروب مجاني من اختيارك' }),
    design: programDesignSchema.optional(),
  })
  .strict();

export const updateProgramSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Program name must be at least 2 characters')
      .max(100, 'Program name cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'برنامج قهوة الصباح المحدث' }),
    slug: z
      .string()
      .trim()
      .min(2, 'Slug must be at least 2 characters')
      .max(100, 'Slug cannot exceed 100 characters')
      .regex(
        /^[a-z0-9\u0621-\u064A]+(-[a-z0-9\u0621-\u064A]+)*$/,
        'Slug must consist of lowercase letters, Arabic characters, numbers, and single hyphens',
      )
      .optional()
      .openapi({ example: 'morning-coffee-v2' }),
    stampsRequired: z
      .number()
      .int('stampsRequired must be an integer')
      .min(2, 'stampsRequired must be at least 2')
      .max(100, 'stampsRequired cannot exceed 100')
      .optional()
      .openapi({ example: 8 }),
    rewardText: z
      .string()
      .trim()
      .min(2, 'Reward description must be at least 2 characters')
      .max(255, 'Reward description cannot exceed 255 characters')
      .optional()
      .openapi({ example: 'مشروب ساخن أو بارد مجاني' }),
    design: programDesignSchema.optional(),
  })
  .strict();

export const programIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Program ID is required').openapi({ example: 'prg_01hy4abc123' }),
  })
  .strict();

export const listProgramsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
    limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
    status: z.enum(['draft', 'published', 'archived']).optional().openapi({ example: 'published' }),
  })
  .strict();

export const programQrQuerySchema = z
  .object({
    format: z.enum(['png', 'svg']).default('png').openapi({ example: 'png' }),
    size: z.coerce.number().int().min(64).max(2048).default(512).openapi({ example: 512 }),
    margin: z.coerce.number().int().min(0).max(20).default(4).openapi({ example: 4 }),
    download: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional()
      .openapi({ example: 'false' }),
  })
  .strict();

export const programResponseSchema = z.object({
  data: programSchema,
});

export const listProgramsResponseSchema = z.object({
  data: z.array(programSchema),
  meta: paginationMetaSchema,
});

export type ProgramDto = z.infer<typeof programSchema>;
export type CreateProgramInput = z.input<typeof createProgramSchema>;
export type UpdateProgramInput = z.input<typeof updateProgramSchema>;
export type ListProgramsQuery = z.infer<typeof listProgramsQuerySchema>;
export type ProgramQrQuery = z.infer<typeof programQrQuerySchema>;
