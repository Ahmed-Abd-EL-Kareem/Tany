import { z } from 'zod';
import '@/platform/openapi.js';
import { paginationMetaSchema } from '@/platform/pagination.js';

export const campaignChannelSchema = z.enum(['whatsapp', 'wallet']);
export const campaignSegmentTypeSchema = z.enum(['all', 'inactive_days', 'near_reward']);
export const campaignStatusSchema = z.enum([
  'draft',
  'scheduled',
  'sending',
  'completed',
  'cancelled',
]);

export const campaignSegmentConfigSchema = z
  .object({
    inactiveDays: z
      .number()
      .int('inactiveDays must be an integer')
      .min(1, 'inactiveDays must be at least 1')
      .max(365, 'inactiveDays cannot exceed 365')
      .optional()
      .openapi({ example: 30 }),
    stampsAway: z
      .number()
      .int('stampsAway must be an integer')
      .min(1, 'stampsAway must be at least 1')
      .max(10, 'stampsAway cannot exceed 10')
      .optional()
      .openapi({ example: 2 }),
    programId: z
      .string()
      .trim()
      .min(1, 'programId cannot be empty')
      .optional()
      .openapi({ example: 'prg_01hy4abc123' }),
  })
  .strict();

export const campaignSchema = z.object({
  id: z.string().openapi({ example: 'cmp_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  name: z.string().openapi({ example: 'حملة استعادة العملاء غير النشطين' }),
  message: z.string().openapi({ example: 'اشتقنالك! تعال النهاردة واحصل على ختم إضافي' }),
  channel: campaignChannelSchema.openapi({ example: 'whatsapp' }),
  templateName: z.string().nullable().optional(),
  templateLanguage: z.string().nullable().optional(),
  templateComponents: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
  segmentType: campaignSegmentTypeSchema.openapi({ example: 'inactive_days' }),
  segmentConfig: campaignSegmentConfigSchema.openapi({ example: { inactiveDays: 30 } }),
  status: campaignStatusSchema.openapi({ example: 'draft' }),
  scheduledAt: z.union([z.string(), z.date()]).nullable().openapi({ example: null }),
  sentAt: z.union([z.string(), z.date()]).nullable().openapi({ example: null }),
  totalRecipients: z.number().int().openapi({ example: 0 }),
  successfulSends: z.number().int().openapi({ example: 0 }),
  failedSends: z.number().int().openapi({ example: 0 }),
  createdBy: z.string().nullable().openapi({ example: 'usr_01hy4abc123' }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-25T10:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-25T10:00:00.000Z' }),
});

export const createCampaignSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Campaign name must be at least 2 characters')
      .max(100, 'Campaign name cannot exceed 100 characters')
      .openapi({ example: 'حملة استعادة العملاء' }),
    message: z
      .string()
      .trim()
      .min(1, 'Campaign message is required')
      .max(1000, 'Campaign message cannot exceed 1000 characters')
      .openapi({ example: 'أهلاً {{name}}! خصم خاص بمناسبة العودة' }),
    channel: campaignChannelSchema.optional().default('whatsapp').openapi({ example: 'whatsapp' }),
    templateName: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .optional()
      .openapi({ example: 'loyalty_reminder' }),
    templateLanguage: z.string().trim().min(2).max(10).optional().openapi({ example: 'ar' }),
    templateComponents: z.array(z.record(z.string(), z.unknown())).optional(),
    segmentType: campaignSegmentTypeSchema.optional().default('all').openapi({ example: 'all' }),
    segmentConfig: campaignSegmentConfigSchema.optional().default({}),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.segmentType === 'inactive_days' && data.segmentConfig?.inactiveDays === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['segmentConfig', 'inactiveDays'],
        message: 'inactiveDays is required when segmentType is inactive_days',
      });
    }
    if (
      data.channel === 'wallet' &&
      (data.templateName || data.templateLanguage || data.templateComponents)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['templateName'],
        message: 'Template fields are only supported for WhatsApp campaigns',
      });
    }
  });

export const updateCampaignSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Campaign name must be at least 2 characters')
      .max(100, 'Campaign name cannot exceed 100 characters')
      .optional()
      .openapi({ example: 'حملة استعادة العملاء - محدثة' }),
    message: z
      .string()
      .trim()
      .min(1, 'Campaign message cannot exceed 1000 characters and cannot be empty')
      .max(1000, 'Campaign message cannot exceed 1000 characters')
      .optional()
      .openapi({ example: 'عرض خاص لأعضاء برنامج الولاء!' }),
    channel: campaignChannelSchema.optional().openapi({ example: 'wallet' }),
    templateName: z.string().trim().min(1).max(128).optional(),
    templateLanguage: z.string().trim().min(2).max(10).optional(),
    templateComponents: z.array(z.record(z.string(), z.unknown())).optional(),
    segmentType: campaignSegmentTypeSchema.optional().openapi({ example: 'near_reward' }),
    segmentConfig: campaignSegmentConfigSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.channel === 'wallet' &&
      (data.templateName || data.templateLanguage || data.templateComponents)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['templateName'],
        message: 'Template fields are only supported for WhatsApp campaigns',
      });
    }
  });

export const scheduleCampaignSchema = z
  .object({
    scheduledAt: z
      .string()
      .datetime({ message: 'scheduledAt must be a valid ISO 8601 datetime string' })
      .openapi({ example: '2026-12-01T14:00:00.000Z' }),
  })
  .strict();

export const campaignIdParamSchema = z
  .object({
    id: z.string().trim().min(1, 'Campaign ID is required').openapi({ example: 'cmp_01hy4abc123' }),
  })
  .strict();

export const listCampaignsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
    limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
    status: campaignStatusSchema.optional().openapi({ example: 'draft' }),
  })
  .strict();

export const campaignPreviewQuerySchema = z
  .object({
    sampleLimit: z.coerce.number().int().min(1).max(50).default(10).openapi({ example: 10 }),
  })
  .strict();

export const campaignResponseSchema = z.object({
  data: campaignSchema,
});

export const listCampaignsResponseSchema = z.object({
  data: z.array(campaignSchema),
  meta: paginationMetaSchema,
});

export const campaignPreviewRecipientSchema = z.object({
  customerId: z.string().openapi({ example: 'cst_01hy4abc123' }),
  name: z.string().openapi({ example: 'أحمد محمود' }),
  phone: z.string().openapi({ example: '+201012345678' }),
  lastVisitAt: z.union([z.string(), z.date()]).nullable().openapi({ example: null }),
  stampsRemaining: z.number().int().optional().openapi({ example: 1 }),
});

export const campaignPreviewResponseSchema = z.object({
  data: z.object({
    campaignId: z.string().openapi({ example: 'cmp_01hy4abc123' }),
    segmentType: campaignSegmentTypeSchema.openapi({ example: 'near_reward' }),
    totalCount: z.number().int().openapi({ example: 42 }),
    sample: z.array(campaignPreviewRecipientSchema),
  }),
});

export const campaignSendStatusSchema = z.enum([
  'pending',
  'sending',
  'sent',
  'failed',
  'awaiting_manual_action',
]);

export const campaignSendSchema = z.object({
  id: z.string().openapi({ example: 'snd_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  campaignId: z.string().openapi({ example: 'cmp_01hy4abc123' }),
  customerId: z.string().openapi({ example: 'cst_01hy4abc123' }),
  phone: z.string().openapi({ example: '+201012345678' }),
  channel: campaignChannelSchema.openapi({ example: 'whatsapp' }),
  status: campaignSendStatusSchema.openapi({ example: 'sent' }),
  externalId: z.string().nullable().openapi({ example: 'msg_ext_123' }),
  errorMessage: z.string().nullable().openapi({ example: null }),
  sentAt: z
    .union([z.string(), z.date()])
    .nullable()
    .openapi({ example: '2026-11-25T15:30:00.000Z' }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-25T15:30:00.000Z' }),
});

export const listCampaignSendsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
    limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
    status: campaignSendStatusSchema.optional().openapi({ example: 'sent' }),
  })
  .strict();

export const listCampaignSendsResponseSchema = z.object({
  data: z.array(campaignSendSchema),
  meta: paginationMetaSchema,
});

export type CampaignDto = z.infer<typeof campaignSchema>;
export type CampaignSendDto = z.infer<typeof campaignSendSchema>;
export type CreateCampaignInput = z.input<typeof createCampaignSchema>;
export type UpdateCampaignInput = z.input<typeof updateCampaignSchema>;
export type ScheduleCampaignInput = z.infer<typeof scheduleCampaignSchema>;
export type ListCampaignsQuery = z.infer<typeof listCampaignsQuerySchema>;
export type ListCampaignSendsQuery = z.infer<typeof listCampaignSendsQuerySchema>;
export type CampaignPreviewQuery = z.infer<typeof campaignPreviewQuerySchema>;
