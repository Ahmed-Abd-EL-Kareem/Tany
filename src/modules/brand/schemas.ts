import { z } from 'zod';
import '@/platform/openapi.js';

export const fontKeySchema = z
  .enum(['cairo', 'alexandria', 'tajawal', 'almarai', 'noto_sans_arabic', 'inter', 'system'])
  .openapi({
    description: 'Allowlisted typography font key',
    example: 'cairo',
  });

export const radiusSchema = z.enum(['none', 'sm', 'md', 'lg', 'full']).openapi({
  description: 'UI border radius tier',
  example: 'md',
});

export const hexColorSchema = z
  .string()
  .trim()
  .regex(
    /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/,
    'Must be a valid 3-digit or 6-digit hex color (e.g. #000 or #18181B)',
  );

export const themeTokensSchema = z
  .object({
    primary: z.string().openapi({ example: '#18181B' }),
    primaryHover: z.string().openapi({ example: '#343439' }),
    primaryActive: z.string().openapi({ example: '#46464D' }),
    primaryForeground: z.string().openapi({ example: '#FFFFFF' }),
    primarySoft: z.string().openapi({ example: '#E4E4E7' }),
    primarySoftForeground: z.string().openapi({ example: '#18181B' }),
    secondary: z.string().optional().openapi({ example: '#71717A' }),
    secondaryHover: z.string().optional(),
    secondaryActive: z.string().optional(),
    secondaryForeground: z.string().optional(),
    secondarySoft: z.string().optional(),
    accent: z.string().optional().openapi({ example: '#0284C7' }),
    accentHover: z.string().optional(),
    accentActive: z.string().optional(),
    accentForeground: z.string().optional(),
    accentSoft: z.string().optional(),
    background: z.string().openapi({ example: '#FFFFFF' }),
    surface: z.string().openapi({ example: '#F8F8F9' }),
    text: z.string().openapi({ example: '#09090B' }),
    textMuted: z.string().openapi({ example: '#77777A' }),
    border: z.string().openapi({ example: '#DADADB' }),
    radius: radiusSchema,
    radiusValue: z.string().openapi({ example: '8px' }),
    fontKey: fontKeySchema,
    fontFamily: z.string().openapi({
      example: "'Cairo', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    }),
  })
  .passthrough()
  .openapi({
    description: 'Derived design tokens for UI theming and components',
  });

export const brandProfileSchema = z.object({
  id: z.string().openapi({ example: 'brd_01hy4abc123' }),
  businessId: z.string().openapi({ example: 'biz_01hy4abc123' }),
  primaryColor: z.string().openapi({ example: '#18181B' }),
  secondaryColor: z.string().nullable().openapi({ example: '#71717A' }),
  accentColor: z.string().nullable().openapi({ example: '#0284C7' }),
  backgroundColor: z.string().openapi({ example: '#FFFFFF' }),
  textColor: z.string().openapi({ example: '#09090B' }),
  radius: radiusSchema,
  fontKey: fontKeySchema,
  logoUrl: z.string().nullable().openapi({ example: 'https://res.cloudinary.com/tany/logo.png' }),
  logoDarkUrl: z.string().nullable().openapi({ example: null }),
  faviconUrl: z
    .string()
    .nullable()
    .openapi({ example: 'https://res.cloudinary.com/tany/favicon.ico' }),
  themeTokens: z.record(z.string(), z.unknown()).openapi({ example: {} }),
  version: z.number().int().openapi({ example: 1 }),
  createdAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:00:00.000Z' }),
  updatedAt: z.union([z.string(), z.date()]).openapi({ example: '2026-11-19T06:30:00.000Z' }),
});

export const updateBrandSchema = z
  .object({
    primaryColor: hexColorSchema.openapi({ example: '#18181B' }),
    secondaryColor: hexColorSchema.nullable().optional().openapi({ example: '#71717A' }),
    accentColor: hexColorSchema.nullable().optional().openapi({ example: '#0284C7' }),
    backgroundColor: hexColorSchema.default('#FFFFFF').openapi({ example: '#FFFFFF' }),
    textColor: hexColorSchema.default('#09090B').openapi({ example: '#09090B' }),
    radius: radiusSchema.default('md'),
    fontKey: fontKeySchema.default('cairo'),
  })
  .strict();

export const assetTypeSchema = z.enum(['logo', 'logo_dark', 'favicon']).default('logo').openapi({
  description: 'Target brand asset type to upload or replace',
  example: 'logo',
});

export const brandResponseSchema = z.object({
  data: brandProfileSchema,
});

export const publicBrandSchema = z.object({
  name: z.string().openapi({ example: 'Al-Aseel Cafe' }),
  slug: z.string().openapi({ example: 'al-aseel-cafe' }),
  primaryColor: z.string().openapi({ example: '#18181B' }),
  secondaryColor: z.string().nullable().openapi({ example: '#71717A' }),
  accentColor: z.string().nullable().openapi({ example: '#0284C7' }),
  backgroundColor: z.string().openapi({ example: '#FFFFFF' }),
  textColor: z.string().openapi({ example: '#09090B' }),
  radius: radiusSchema,
  fontKey: fontKeySchema,
  logoUrl: z.string().nullable().openapi({ example: 'https://res.cloudinary.com/tany/logo.png' }),
  logoDarkUrl: z.string().nullable().openapi({ example: null }),
  faviconUrl: z
    .string()
    .nullable()
    .openapi({ example: 'https://res.cloudinary.com/tany/favicon.ico' }),
  themeTokens: z.record(z.string(), z.unknown()).openapi({ example: {} }),
  version: z.number().int().openapi({ example: 1 }),
});

export const publicBrandResponseSchema = z.object({
  data: publicBrandSchema,
});

export type BrandFontKey = z.infer<typeof fontKeySchema>;
export type BrandRadius = z.infer<typeof radiusSchema>;
export type BrandAssetType = z.infer<typeof assetTypeSchema>;
export type BrandProfileDto = z.infer<typeof brandProfileSchema>;
export type PublicBrandDto = z.infer<typeof publicBrandSchema>;
export type UpdateBrandInput = z.infer<typeof updateBrandSchema>;
export type ThemeTokensDto = z.infer<typeof themeTokensSchema>;
