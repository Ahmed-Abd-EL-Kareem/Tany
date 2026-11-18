import { z } from 'zod';
import { registerRoute } from '@/platform/openapi.js';

export const authOkResponseSchema = z.object({
  ok: z.boolean(),
});

registerRoute({
  method: 'get',
  path: '/api/auth/ok',
  summary: 'Better Auth Health Verification',
  description: 'Returns ok: true to confirm Better Auth engine is mounted and responsive.',
  tags: ['Auth'],
  responses: {
    200: {
      description: 'Better Auth service is running and responsive.',
      content: {
        'application/json': {
          schema: authOkResponseSchema,
        },
      },
    },
  },
});
