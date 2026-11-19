import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import { brandResponseSchema, updateBrandSchema, publicBrandResponseSchema } from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'BAD_REQUEST' }),
    message: z.string().openapi({ example: 'WCAG contrast requirement failed' }),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'get',
  path: '/api/v1/public/brand/{slug}',
  summary: 'Get Public Brand by Shop Slug',
  description:
    'Retrieves public-safe brand configuration and design tokens for a shop by its unique URL slug. Used for branded customer join pages and public QR landing pages. No authentication required.',
  tags: ['Brand'],
  request: {
    params: z.object({
      slug: z.string().openapi({ example: 'al-aseel-cafe', description: 'Business unique slug' }),
    }),
  },
  responses: {
    200: {
      description: 'Public-safe brand styling and theme tokens',
      content: { 'application/json': { schema: publicBrandResponseSchema } },
    },
    404: {
      description: 'Business not found or not active',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'get',
  path: '/api/v1/brand',
  summary: 'Get Brand Settings',
  description:
    'Retrieves the current shop branding tokens, colors, radius, and typography font key. Accessible to all shop members.',
  tags: ['Brand'],
  responses: {
    200: {
      description: 'Current shop brand configuration',
      content: { 'application/json': { schema: brandResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: access denied',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'put',
  path: '/api/v1/brand',
  summary: 'Update Brand Settings',
  description:
    'Upserts shop brand configuration. Validates hex color format, enforces WCAG 2.1 AA contrast ratios (minimum 4.5:1 text/background and 3:1 primary/background), and restricts fonts to allowlist. Restricted to shop owners.',
  tags: ['Brand'],
  request: {
    body: {
      content: { 'application/json': { schema: updateBrandSchema } },
    },
  },
  responses: {
    200: {
      description: 'Brand updated successfully with incremented version',
      content: { 'application/json': { schema: brandResponseSchema } },
    },
    400: {
      description: 'Validation failed, invalid hex, unknown font, or failed WCAG contrast check',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only shop owner can modify brand settings',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

registerRoute({
  method: 'post',
  path: '/api/v1/brand/logo',
  summary: 'Upload Brand Logo or Favicon',
  description:
    'Uploads a brand image asset (logo, dark mode logo, or favicon) to cloud storage and updates brand URLs. Enforces 2MB size limit, rejects SVGs, and allows PNG, JPG, and WebP. Restricted to shop owners.',
  tags: ['Brand'],
  request: {
    body: {
      content: {
        'multipart/form-data': {
          schema: z.object({
            file: z.string().openapi({
              type: 'string',
              format: 'binary',
              description: 'Image file (PNG, JPG, or WebP, max 2MB)',
            }),
            assetType: z.enum(['logo', 'logo_dark', 'favicon']).optional().openapi({
              description: 'Target asset type to replace (defaults to logo)',
              example: 'logo',
            }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Asset uploaded successfully and brand profile updated',
      content: { 'application/json': { schema: brandResponseSchema } },
    },
    400: {
      description: 'Validation failed (missing file, invalid type/SVG, or file exceeds 2MB)',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    403: {
      description: 'Forbidden: only shop owner can upload brand assets',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});
