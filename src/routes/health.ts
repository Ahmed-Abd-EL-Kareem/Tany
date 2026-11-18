import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { checkDbHealth } from '@/db/client.js';
import { checkRedisHealth } from '@/platform/redis.js';
import { registerRoute } from '@/platform/openapi.js';

export const healthRouter = Router();

// Zod schemas for OpenAPI
export const serviceStatusSchema = z.object({
  status: z.enum(['ok', 'fail']),
  latencyMs: z.number().optional(),
  error: z.string().optional(),
});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  data: z.object({
    timestamp: z.string().datetime(),
    uptime: z.number(),
    services: z.object({
      database: serviceStatusSchema,
      redis: serviceStatusSchema,
    }),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// Register health check route in OpenAPI
registerRoute({
  method: 'get',
  path: '/api/v1/health',
  summary: 'System Health Check',
  description:
    'Returns API liveness and readiness status, including database and Redis connectivity metrics.',
  tags: ['System'],
  responses: {
    200: {
      description: 'All system services are operational.',
      content: {
        'application/json': {
          schema: healthResponseSchema,
        },
      },
    },
    503: {
      description: 'One or more system services are degraded or unreachable.',
      content: {
        'application/json': {
          schema: healthResponseSchema,
        },
      },
    },
  },
});

export async function handleHealthCheck(
  _req: Request,
  res: Response,
  dbChecker = checkDbHealth,
  redisChecker = checkRedisHealth,
): Promise<void> {
  const [dbStatus, redisStatus] = await Promise.all([dbChecker(), redisChecker()]);

  const isHealthy = dbStatus.status === 'ok' && redisStatus.status === 'ok';

  const responseBody: HealthResponse = {
    status: isHealthy ? 'ok' : 'degraded',
    data: {
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      services: {
        database: dbStatus,
        redis: redisStatus,
      },
    },
  };

  res.status(isHealthy ? 200 : 503).json(responseBody);
}

healthRouter.get('/health', (req, res, next) => {
  handleHealthCheck(req, res).catch(next);
});
