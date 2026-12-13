import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { config } from '@/config/env.js';
import { BadRequestError, UnauthorizedError } from '@/platform/errors.js';
import { getJobRunner, verifyQStashSignature, type JobRunner } from '@/platform/job-runner.js';
import { registerRoute } from '@/platform/openapi.js';

export const internalJobBodySchema = z
  .object({
    type: z.string().trim().min(1).openapi({ example: 'wallet.update_card_object' }),
    payload: z.record(z.string(), z.unknown()).openapi({
      example: { businessId: 'biz_1', cardId: 'crd_1' },
    }),
  })
  .strict();

export const internalJobResponseSchema = z.object({
  data: z.object({
    processed: z.boolean().openapi({ example: true }),
    type: z.string().openapi({ example: 'wallet.update_card_object' }),
  }),
});

const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

registerRoute({
  method: 'post',
  path: '/api/v1/internal/jobs',
  summary: 'Execute Signed Background Job (Upstash QStash)',
  description:
    'Internal webhook invoked by Upstash QStash to execute queued background tasks. Verified strictly using Upstash-Signature cryptographic signing keys.',
  tags: ['Internal'],
  request: {
    headers: z.object({
      'upstash-signature': z.string().openapi({
        example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        description: 'Upstash QStash cryptographic signature header for webhook verification',
      }),
      'x-request-id': z.string().optional().openapi({
        example: 'req_01hy4abc123',
        description: 'Request correlation ID',
      }),
    }),
    body: {
      description: 'Signed background job dispatch payload',
      content: {
        'application/json': {
          schema: internalJobBodySchema,
          example: {
            type: 'wallet.update_card_object',
            payload: {
              businessId: 'biz_01hy4abc123',
              cardId: 'crd_01hy4xyz789',
              action: 'refresh_balance',
            },
          },
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Job executed successfully',
      content: { 'application/json': { schema: internalJobResponseSchema } },
    },
    400: {
      description: 'Invalid job payload or unknown job type',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
    401: {
      description: 'Missing or invalid Upstash-Signature header',
      content: { 'application/json': { schema: errorResponseSchema } },
    },
  },
});

export interface InternalJobsRouterDeps {
  getRunner?: () => JobRunner;
  verifySignature?: (params: {
    signature: string | undefined;
    rawBody: string;
    url: string;
  }) => Promise<void>;
}

export function createInternalJobsRouter(deps: InternalJobsRouterDeps = {}): Router {
  const router = Router();
  const resolveRunner = deps.getRunner ?? getJobRunner;
  const verify = deps.verifySignature ?? verifyQStashSignature;

  router.post(
    '/internal/jobs',
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const signatureHeader = req.headers['upstash-signature'];
        const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
        const reqWithRaw = req as Request & { rawBody?: Buffer };
        if (!reqWithRaw.rawBody) {
          throw new UnauthorizedError('Missing raw request body for signature verification');
        }
        const rawBody = reqWithRaw.rawBody.toString('utf-8');
        const expectedUrl = `${config.API_BASE_URL.replace(/\/+$/, '')}/api/v1/internal/jobs`;

        await verify({ signature, rawBody, url: expectedUrl });

        const parsed = internalJobBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new BadRequestError('Invalid job payload', parsed.error.flatten());
        }

        await resolveRunner().dispatch(parsed.data.type, parsed.data.payload);

        res.status(200).json({
          data: {
            processed: true,
            type: parsed.data.type,
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

export const internalJobsRouter = createInternalJobsRouter();
