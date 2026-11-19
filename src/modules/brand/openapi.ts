import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';
import { brandResponseSchema, updateBrandSchema } from './schemas.js';

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().openapi({ example: 'BAD_REQUEST' }),
    message: z.string().openapi({ example: 'WCAG contrast requirement failed' }),
    details: z.unknown().optional(),
  }),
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
